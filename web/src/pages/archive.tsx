// The Archive: decks put away, as boxes. Each box says how much of it is probably still remembered; clicking one
// opens a drawer (a sheet on phones) with its forgetting curve and Restore. Select several to restore or delete them at once.
import { useEffect, useMemo, useState } from "react";
import { ArchiveRestore, ArrowDownUp, Check, ChevronLeft, MoreHorizontal, SearchCode, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { api, type ArchivedDeck } from "@/lib/api";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { usePhone } from "@/lib/phone";
import { Page } from "@/components/page";
import { leafOf, parentOf } from "@/components/move-deck";
import { DeckIcon } from "@/components/deck-icon";
import { hasPicture } from "@/lib/deck-icons";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { fmtDate as formatDate, fmtNumber, fmtPercent, t as tr, useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";

const enc = encodeURIComponent;
const n = (x: number) => fmtNumber(x);
const cardsTxt = (x: number) => tr("decks.common.cardsCount", { count: x, n: n(x) });
const pct = (r: number) => fmtPercent(r, { maximumFractionDigits: 0 });
const DAY = 86400_000;
const DRAWER_W = 400;

function rich(template: string, node: React.ReactNode) {
  const i = template.indexOf("\0");
  if (i < 0) return template;
  return <>{template.slice(0, i)}{node}{template.slice(i + 1)}</>;
}

function studiedAgo(iso: string) {
  const d = Math.round((Date.now() - new Date(iso).getTime()) / DAY);
  if (d <= 0) return tr("decks.archive.studiedToday");
  if (d === 1) return tr("decks.archive.studiedYesterday");
  if (d < 14) return tr("decks.archive.studiedDaysAgo", { count: d, n: n(d) });
  if (d < 60) {
    const w = Math.round(d / 7);
    return tr("decks.archive.studiedWeeksAgo", { count: w, n: n(w) });
  }
  if (d < 365) {
    const m = Math.round(d / 30);
    return tr("decks.archive.studiedMonthsAgo", { count: m, n: n(m) });
  }
  if (d < 548) return tr("decks.archive.studiedYearAgo");
  const y = Math.round(d / 365);
  return tr("decks.archive.studiedYearsAgo", { count: y, n: n(y) });
}
function wait(days: number) {
  if (days < 14) {
    const d = Math.max(1, Math.round(days));
    return tr("decks.archive.waitDays", { count: d, n: n(d) });
  }
  if (days < 60) {
    const w = Math.round(days / 7);
    return tr("decks.archive.waitWeeks", { count: w, n: n(w) });
  }
  if (days < 365) {
    const m = Math.round(days / 30);
    return tr("decks.archive.waitMonths", { count: m, n: n(m) });
  }
  const y = Math.round(days / 36.5) / 10;
  return tr("decks.archive.waitYears", { count: y, n: n(y) });
}
const fmtDate = (iso: string) => formatDate(iso, { month: "short", day: "numeric", ...(new Date(iso).getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });

type Sort = "recent" | "oldest" | "name" | "size" | "weak";
const SORTS: [Sort, string][] = [
  ["recent", "decks.archive.sortRecent"],
  ["oldest", "decks.archive.sortOldest"],
  ["name", "decks.archive.sortName"],
  ["size", "decks.archive.sortSize"],
  ["weak", "decks.archive.sortWeak"],
];

export function ArchivePage() {
  const { t } = useI18n();
  const phone = usePhone();
  const [list, setList] = useState<ArchivedDeck[] | null>(null);
  const [sort, setSort] = useState<Sort>(() => (localStorage.getItem("etude.archiveSort") as Sort) || "recent");
  const [open, setOpen] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<ArchivedDeck[] | null>(null);
  const [leaving, setLeaving] = useState<Set<string>>(new Set());

  const reload = () => api.archive().then(setList).catch((e) => toast.error((e as Error).message));
  useEffect(() => {
    reload();
    const onFocus = () => reload();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
  useEffect(() => localStorage.setItem("etude.archiveSort", sort), [sort]);

  const sorted = useMemo(() => {
    const at = (d: ArchivedDeck) => (d.lastReview ? new Date(d.lastReview).getTime() : 0);
    const f: Record<Sort, (a: ArchivedDeck, b: ArchivedDeck) => number> = {
      recent: (a, b) => at(b) - at(a),
      oldest: (a, b) => at(a) - at(b),
      name: (a, b) => leafOf(a.name).localeCompare(leafOf(b.name)),
      size: (a, b) => b.cards - a.cards,
      weak: (a, b) => (a.recall ?? 2) - (b.recall ?? 2),
    };
    return [...(list ?? [])].sort(f[sort]);
  }, [list, sort]);
  const total = (list ?? []).reduce((a, d) => a + d.cards, 0);

  /** Fades the rows out, then does the change, then offers Undo. */
  const restore = async (ds: ArchivedDeck[]) => {
    if (busy || !ds.length) return;
    setBusy(true);
    setLeaving(new Set(ds.map((d) => d.name)));
    await new Promise((r) => setTimeout(r, 220));
    try {
      for (const d of ds) await api.setDeckArchived(d.name, false);
      const due = ds.reduce((a, d) => a + d.due, 0);
      toast.success(ds.length === 1 ? t("decks.actions.restoredToast", { name: leafOf(ds[0].name) }) : t("decks.archive.restoredManyToast", { count: ds.length, n: n(ds.length) }), {
        description: due ? t("decks.archive.cardsDueNow", { count: due, n: n(due) }) : undefined,
        action: {
          label: t("decks.common.undo"),
          onClick: async () => {
            try {
              for (const d of ds) await api.setDeckArchived(d.name, true);
              reload();
            } catch (e) {
              toast.error((e as Error).message);
            }
          },
        },
      });
      setSel(new Set());
      setSelecting(false);
      setOpen(null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      await reload();
      setLeaving(new Set());
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!deleting || busy) return;
    setBusy(true);
    try {
      for (const d of deleting) await api.deleteDeck(d.name, true);
      toast.success(deleting.length === 1 ? t("decks.actions.deletedToast", { name: leafOf(deleting[0].name) }) : t("decks.archive.deletedManyToast", { count: deleting.length, n: n(deleting.length) }));
      setSel(new Set());
      setSelecting(false);
      setOpen(null);
      setDeleting(null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      await reload();
      setBusy(false);
    }
  };
  const chosen = sorted.filter((d) => sel.has(d.name));
  const toggleSel = (name: string) => {
    const next = new Set(sel);
    next.has(name) ? next.delete(name) : next.add(name);
    setSel(next);
  };
  const openDeck = list?.find((d) => d.name === open) ?? null;
  const shownSheetDeck = useRetainedValue(openDeck);
  const drawer = !phone && Boolean(openDeck);
  const drawerPresence = usePresence(drawer, EXIT_MS.drawer);
  const shownDrawerDeck = useRetainedValue(drawer ? openDeck : null, drawerPresence.mounted);
  const shownDeleting = useRetainedValue(deleting);

  // Esc closes the drawer (or stops selecting).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || (e.target as HTMLElement).closest?.("input,textarea,[role=dialog],[role=menu]")) return;
      if (open) setOpen(null);
      else if (selecting) { setSelecting(false); setSel(new Set()); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, selecting]);

  return (
    <div className="transition-[padding] duration-200" style={{ paddingRight: drawer ? DRAWER_W : 0 }}>
    <Page className={cn("max-w-[60rem]", selecting && "pb-28")}>
      <header className="mb-6">
        <button onClick={() => navigate("/")} className="-ml-2 mb-1 inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-[15px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"><ChevronLeft className="size-4" />{t("decks.common.library")}</button>
        <h1 className="lib-title text-[2rem] leading-[1.1] font-semibold">{t("decks.common.archive")}</h1>
        {list && list.length > 0 && (
          <p className="mt-2 max-w-[36rem] text-[15px] leading-relaxed text-pretty text-muted-foreground">
            {t("decks.archive.subtitle", { count: list.length, n: n(list.length), cards: cardsTxt(total) })}
          </p>
        )}
      </header>

      {list && list.length > 0 && (
        <div className="mb-3 flex items-center justify-end gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="lib-quiet inline-flex h-10 items-center gap-2 rounded-full px-3.5 text-[14px] font-semibold" aria-label={t("decks.archive.sortAria")}>
                <ArrowDownUp className="size-4" />
                {!phone && t(SORTS.find(([k]) => k === sort)![1])}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t("decks.archive.sortBy")}</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={sort} onValueChange={(v) => setSort(v as Sort)}>
                {SORTS.map(([k, key]) => <DropdownMenuRadioItem key={k} value={k} className="h-9">{t(key)}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <button className="lib-quiet inline-flex h-10 items-center rounded-full px-4 text-[14px] font-semibold" onClick={() => { setSelecting(!selecting); setSel(new Set()); }}>
            {selecting ? t("decks.common.done") : t("decks.archive.select")}
          </button>
        </div>
      )}

      {!list && <div className="et-shimmer h-48 rounded-[24px]" />}
      {list && list.length === 0 && <ArchiveEmpty />}

      {sorted.length > 0 && (
        <div role="list" aria-label={t("decks.archive.listAria")} data-loaded-fade className={cn("grid auto-rows-fr", phone ? "grid-cols-2 gap-2.5" : "grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3.5")}>
          {sorted.map((d) => (
            <Tile
              key={d.name}
              d={d}
              phone={phone}
              open={open === d.name}
              selecting={selecting}
              checked={sel.has(d.name)}
              leaving={leaving.has(d.name)}
              onOpen={() => (selecting ? toggleSel(d.name) : setOpen(open === d.name ? null : d.name))}
              onRestore={() => restore([d])}
              onDelete={() => setDeleting([d])}
            />
          ))}
        </div>
      )}
      {list && list.length > 0 && <p className="mt-8 text-center text-[13.5px] text-muted-foreground/80">{t("decks.archive.reassurance")}</p>}

      {selecting && (
        <div className="fixed inset-x-0 bottom-[calc(var(--tabbar-h,0px)+1rem)] z-40 flex justify-center px-4">
          <div className="et-glass-popover flex w-full max-w-[34rem] items-center gap-2 rounded-full p-2 pl-4" role="toolbar" aria-label={t("decks.archive.selectedToolbarAria")}>
            <span className="min-w-0 flex-1 truncate text-[14.5px] font-medium">
              {chosen.length
                ? t("decks.archive.selectedSummary", { n: n(chosen.length), cards: cardsTxt(chosen.reduce((a, d) => a + d.cards, 0)) })
                : t("decks.archive.tapToSelect")}
            </span>
            <button className="lib-primary inline-flex h-10 items-center gap-2 rounded-full px-4 text-[14px] font-semibold disabled:opacity-50" disabled={!chosen.length || busy} onClick={() => restore(chosen)}><ArchiveRestore className="size-4" />{t("decks.common.restore")}</button>
            <button className="inline-flex h-10 items-center gap-2 rounded-full px-3 text-[14px] font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-40" disabled={!chosen.length || busy} onClick={() => setDeleting(chosen)} aria-label={t("decks.archive.deleteForGoodAria")}><Trash2 className="size-4" />{!phone && t("decks.common.delete")}</button>
            <button className="flex size-10 items-center justify-center rounded-full text-muted-foreground hover:bg-accent" onClick={() => { setSelecting(false); setSel(new Set()); }} aria-label={t("decks.archive.stopSelectingAria")}><X className="size-4" /></button>
          </div>
        </div>
      )}

      {phone && (
        <Sheet open={Boolean(openDeck)} onOpenChange={(o) => !o && setOpen(null)}>
          <SheetContent side="bottom" className="max-h-[88dvh] overflow-y-auto rounded-t-3xl px-5 pt-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            {shownSheetDeck && (
              <>
                <div className="flex items-center gap-3.5 pr-8">
                  <DeckIcon icon={shownSheetDeck.icon} size={52} className="lib-art" />
                  <div className="min-w-0">
                    <SheetTitle className="lib-title text-[1.45rem] leading-tight font-semibold">{leafOf(shownSheetDeck.name)}</SheetTitle>
                    <SheetDescription className="text-[14px]">
                      {parentOf(shownSheetDeck.name)
                        ? t("decks.archive.inParentCards", { parent: leafOf(parentOf(shownSheetDeck.name)), cards: cardsTxt(shownSheetDeck.cards) })
                        : cardsTxt(shownSheetDeck.cards)}
                    </SheetDescription>
                  </div>
                </div>
                <div className="mt-4"><Body d={shownSheetDeck} busy={busy} onRestore={() => openDeck && restore([openDeck])} onDelete={() => openDeck && setDeleting([openDeck])} /></div>
              </>
            )}
          </SheetContent>
        </Sheet>
      )}

      {drawerPresence.mounted && shownDrawerDeck && (
        <aside
          {...drawerPresence.props}
          className="archive-drawer fixed inset-y-0 z-30 overflow-y-auto bg-background px-6 pt-6 pb-36"
          style={{ width: DRAWER_W, right: "var(--agent-offset, 0px)" }}
          aria-label={leafOf(shownDrawerDeck.name)}
        >
          <div className="mb-4 flex items-center gap-3.5">
            <DeckIcon icon={shownDrawerDeck.icon} size={60} className="lib-art" />
            <div className="min-w-0 flex-1">
              {parentOf(shownDrawerDeck.name) && <div className="truncate text-[13.5px] text-muted-foreground">{leafOf(parentOf(shownDrawerDeck.name))} ›</div>}
              <h2 className="lib-title text-[1.5rem] leading-tight font-semibold">{leafOf(shownDrawerDeck.name)}</h2>
              <div className="mt-0.5 text-[14px] text-muted-foreground">
                {shownDrawerDeck.subdecks.length
                  ? t("decks.archive.cardsAndSubdecks", {
                      cards: cardsTxt(shownDrawerDeck.cards),
                      subdecks: t("decks.common.subdecksCount", { count: shownDrawerDeck.subdecks.length, n: n(shownDrawerDeck.subdecks.length) }),
                    })
                  : cardsTxt(shownDrawerDeck.cards)}
              </div>
            </div>
            <button className="flex size-9 shrink-0 items-center justify-center self-start rounded-full text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => openDeck && setOpen(null)} aria-label={t("decks.common.close")} title={t("decks.archive.closeTitle")}><X className="size-4" /></button>
          </div>
          <Body d={shownDrawerDeck} busy={busy} onRestore={() => openDeck && restore([openDeck])} onDelete={() => openDeck && setDeleting([openDeck])} />
        </aside>
      )}

      <AlertDialog open={Boolean(deleting)} onOpenChange={(o) => !o && !busy && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {shownDeleting?.length === 1
                ? t("decks.archive.deleteOneTitle", { name: leafOf(shownDeleting[0].name) })
                : t("decks.archive.deleteManyTitle", { count: shownDeleting?.length ?? 0, n: n(shownDeleting?.length ?? 0) })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("decks.archive.deleteBody", { cards: cardsTxt((shownDeleting ?? []).reduce((a, d) => a + d.cards, 0)) })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t("decks.common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={busy} onClick={(e) => { e.preventDefault(); void remove(); }}>
              {t("decks.archive.deleteConfirm", { cards: cardsTxt((shownDeleting ?? []).reduce((a, d) => a + d.cards, 0)) })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Page>
    </div>
  );
}

function ArchiveEmpty() {
  const { t } = useI18n();
  return (
    <section className="flex flex-col items-center px-6 py-16 text-center">
      <div className="relative mb-6 h-16 w-24" aria-hidden>
        <span className="absolute inset-x-3 top-0 h-12 rotate-[-6deg] rounded-lg border bg-card" />
        <span className="absolute inset-x-1 top-2 h-12 rotate-[4deg] rounded-lg border bg-card" />
        <span className="absolute inset-x-0 top-4 flex h-12 items-center justify-center rounded-lg border bg-card text-muted-foreground"><ArchiveRestore className="size-6" /></span>
      </div>
      <h2 className="lib-title text-[1.5rem] font-semibold">{t("decks.archive.emptyTitle")}</h2>
      <p className="mt-2 max-w-[24rem] text-[15px] leading-relaxed text-pretty text-muted-foreground">{t("decks.archive.emptyBody")}</p>
    </section>
  );
}

/** One box: the deck's picture, name, size, when it was last studied and how much is still known. */
function Tile({ d, phone, open, selecting, checked, leaving, onOpen, onRestore, onDelete }: {
  d: ArchivedDeck; phone: boolean; open: boolean; selecting: boolean; checked: boolean; leaving: boolean;
  onOpen(): void; onRestore(): void; onDelete(): void;
}) {
  const { t } = useI18n();
  const parent = parentOf(d.name);
  return (
    <div
      role="listitem"
      tabIndex={0}
      data-archived={d.name}
      aria-label={leafOf(d.name)}
      aria-pressed={selecting ? checked : undefined}
      className={cn(
        "archive-tile lib-panel relative flex min-w-0 cursor-pointer flex-col rounded-[22px] select-none",
        phone ? "p-3 pb-3.5" : "p-3.5 pb-4",
        open && "on",
        checked && "chk",
        leaving && "lib-out",
      )}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("button,[role=menuitem]")) return;
        onOpen();
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        onOpen();
      }}
    >
      {(hasPicture(d.icon) || !phone) && (
        <div className="mb-2.5 flex min-h-9 items-start">
          {hasPicture(d.icon) && <DeckIcon icon={d.icon} size={phone ? 46 : 56} className="lib-art archive-art" />}
          <span className="flex-1" />
          {selecting ? (
            <button
              className={cn("flex size-6 shrink-0 items-center justify-center rounded-md border-2", checked ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40")}
              onClick={onOpen}
              aria-label={t("decks.archive.selectDeckAria", { name: leafOf(d.name) })}
              aria-pressed={checked}
            >
              {checked && <Check className="size-3.5" strokeWidth={3} />}
            </button>
          ) : (
            !phone && <span className="-mt-1 -mr-1.5"><RowMenu d={d} onRestore={onRestore} onDelete={onDelete} /></span>
          )}
        </div>
      )}
      {phone && !d.icon && selecting && <span className={cn("absolute top-3 right-3 flex size-6 items-center justify-center rounded-md border-2", checked ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40")}>{checked && <Check className="size-3.5" strokeWidth={3} />}</span>}
      {parent && <div className="truncate text-[13px] text-muted-foreground">{leafOf(parent)} ›</div>}
      <div className={cn("truncate font-semibold", phone ? "text-[15px]" : "text-[16px]", phone && !d.icon && selecting && "pr-8")}>{leafOf(d.name)}</div>
      <div className="mt-0.5 truncate text-[13.5px] text-muted-foreground">{cardsTxt(d.cards)}</div>
      {d.lastReview && <div className="truncate text-[13.5px] text-muted-foreground">{studiedAgo(d.lastReview)}</div>}
      <div className="mt-auto pt-3" title={t("decks.archive.recallTooltip")}>
        {d.recall != null ? (
          <>
            <span className="lib-track h-1 rounded-full">
              <span className="block h-full rounded-full bg-muted-foreground/60" style={{ width: `${d.recall * 100}%` }} />
            </span>
            <div className="mt-1.5 text-[13px] text-muted-foreground">
              {rich(t("decks.archive.stillKnown", { pct: "\0" }), <b className="font-bold text-foreground tabular">{pct(d.recall)}</b>)}
            </div>
          </>
        ) : (
          <>
            <span className="lib-track h-1 rounded-full" />
            <div className="mt-1.5 text-[13px] text-muted-foreground">{t("decks.archive.neverStudied")}</div>
          </>
        )}
      </div>
    </div>
  );
}

function RowMenu({ d, onRestore, onDelete }: { d: ArchivedDeck; onRestore(): void; onDelete(): void }) {
  const { t } = useI18n();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={t("decks.actions.moreFor", { name: leafOf(d.name) })}><MoreHorizontal className="size-4" /></button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem className="h-9" onClick={onRestore}><ArchiveRestore />{t("decks.common.restore")}</DropdownMenuItem>
        <DropdownMenuItem className="h-9" onClick={() => navigate(`/deck?name=${enc(d.name)}`)}><SearchCode />{t("decks.archive.openDeck")}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="h-9" variant="destructive" onClick={onDelete}><Trash2 />{t("decks.common.deleteForGoodEllipsis")}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The drawer and the phone sheet: the forgetting curve, the facts, the subdecks, then Restore. */
function Body({ d, busy, onRestore, onDelete }: { d: ArchivedDeck; busy: boolean; onRestore(): void; onDelete(): void }) {
  const { t } = useI18n();
  return (
    <div className="min-w-0">
      {d.curve.length > 1 && (
        <div className="rounded-[20px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] px-4 pt-3.5 pb-3">
          <Curve d={d} />
          {d.recall != null && d.lastReview && (
            <p className="mt-2 text-[14px] leading-relaxed text-pretty text-muted-foreground">
              {rich(
                d.due
                  ? t("decks.archive.curveSummaryWithDue", { count: d.due, n: n(d.due), date: fmtDate(d.lastReview), pct: "\0" })
                  : t("decks.archive.curveSummary", { date: fmtDate(d.lastReview), pct: "\0" }),
                <b className="font-semibold text-foreground">{pct(d.recall)}</b>,
              )}
            </p>
          )}
        </div>
      )}
      <div className="mt-4 grid grid-cols-3 gap-3">
        <Fact label={t("decks.archive.factLastStudied")} value={d.lastReview ? fmtDate(d.lastReview) : t("decks.archive.never")} />
        <Fact label={t("decks.detail.cardsLabel")} value={n(d.cards)} />
        <Fact label={t("decks.archive.factDueIfRestored")} value={cardsTxt(d.due)} />
      </div>
      {d.subdecks.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-1.5">
          {d.subdecks.map((s) => (
            <span key={s.name} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-card px-3 text-[14px] shadow-[0_0_0_1px_var(--border)]">{leafOf(s.name)}<i className="text-muted-foreground not-italic tabular">{n(s.cards)}</i></span>
          ))}
        </div>
      )}
      <div className="mt-6 flex gap-2.5">
        <button className="lib-primary inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full text-[15px] font-semibold disabled:opacity-50" disabled={busy} onClick={onRestore}><ArchiveRestore className="size-4" />{t("decks.common.restore")}</button>
        <button className="lib-quiet inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full text-[15px] font-semibold" onClick={() => navigate(`/deck?name=${enc(d.name)}&tab=cards`)}><SearchCode className="size-4" />{t("decks.archive.seeCards")}</button>
      </div>
      <div className="mt-3 flex justify-center">
        <button className="inline-flex h-9 items-center rounded-lg px-2 text-[14.5px] font-medium text-destructive hover:underline" onClick={onDelete}>{t("decks.common.deleteForGoodEllipsis")}</button>
      </div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[13px] text-muted-foreground">{label}</div>
      <div className="mt-0.5 truncate text-[15.5px] font-semibold tabular">{value}</div>
    </div>
  );
}

/** Predicted recall from the last review to some weeks ahead: solid up to today, dashed after. */
function Curve({ d }: { d: ArchivedDeck }) {
  const { t } = useI18n();
  const W = 340, H = 170, pl = 40, pr = 12, pt = 14, pb = 26;
  const c = d.curve;
  const x0 = c[0].days, x1 = c[c.length - 1].days;
  const lo = Math.max(0, Math.min(0.5, Math.floor(Math.min(...c.map((p) => p.recall)) * 4) / 4));
  const X = (days: number) => pl + ((days - x0) / Math.max(1e-6, x1 - x0)) * (W - pl - pr);
  const Y = (r: number) => pt + ((1 - r) / (1 - lo)) * (H - pt - pb);
  const path = (pts: typeof c) => pts.map((p, i) => `${i ? "L" : "M"}${X(p.days).toFixed(1)},${Y(p.recall).toFixed(1)}`).join("");
  const past = c.filter((p) => p.days <= 0);
  const now = d.recall ?? c.find((p) => p.days >= 0)!.recall;
  const future = [{ days: 0, recall: now }, ...c.filter((p) => p.days > 0)];
  // When it reaches 75% (or how low it gets by the end of the chart).
  const target = now > 0.75 ? future.find((p) => p.recall <= 0.75) : null;
  const end = c[c.length - 1];
  const note = target
    ? t("decks.archive.recallIn", { pct: pct(0.75), duration: wait(target.days) })
    : t("decks.archive.recallIn", { pct: pct(end.recall), duration: wait(end.days) });
  const ticks = [1, (1 + lo) / 2, lo];
  return (
    <figure className="min-w-0">
      <figcaption className="score-kicker mb-2 font-semibold">{t("decks.archive.curveHeading")}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full overflow-visible" role="img" aria-label={t("decks.archive.curveAria", { pct: pct(now), note })}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pl} x2={W - pr} y1={Y(tick)} y2={Y(tick)} stroke="var(--border)" />
            <text x={pl - 8} y={Y(tick) + 4} textAnchor="end" fontSize="12" fill="var(--muted-foreground)">{pct(tick)}</text>
          </g>
        ))}
        <line x1={X(0)} x2={X(0)} y1={Y(now) + 6} y2={H - pb} stroke="var(--muted-foreground)" strokeOpacity="0.5" strokeDasharray="2 3" />
        <text x={X(0)} y={H - 6} textAnchor="middle" fontSize="12" fill="var(--muted-foreground)">{t("decks.archive.todayAxis")}</text>
        {past.length > 0 && <path d={path([...past, { days: 0, recall: now }])} fill="none" stroke="var(--foreground)" strokeWidth="2" strokeLinecap="round" />}
        <path d={path(future)} fill="none" stroke="var(--muted-foreground)" strokeOpacity="0.8" strokeWidth="1.8" strokeDasharray="4 4" />
        <circle cx={X(0)} cy={Y(now)} r="5" fill="var(--card)" stroke="var(--foreground)" strokeWidth="2" />
        <text x={X(0) + 9} y={Y(now) < pt + 22 ? Y(now) + 20 : Y(now) - 9} fontSize="13.5" fontWeight="700" fill="var(--foreground)">{pct(now)}</text>
        <text x={W - pr} y={Math.min(H - pb - 6, Y(end.recall) + 18)} textAnchor="end" fontSize="12.5" fill="var(--muted-foreground)">{note}</text>
      </svg>
    </figure>
  );
}
