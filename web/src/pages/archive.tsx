// The Archive: decks put away, as boxes. Each box says how much of it is probably still remembered; clicking one
// opens a drawer (a sheet on phones) with its forgetting curve and Restore. Select several to restore or delete them at once.
import { useEffect, useMemo, useRef, useState } from "react";
import { Archive, ArchiveRestore, ArrowDownUp, Check, ChevronLeft, ListChecks, MoreHorizontal, SearchCode, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { api, type ArchivedDeck } from "@/lib/api";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { usePhone } from "@/lib/phone";
import { Page } from "@/components/page";
import { Button } from "@/components/ui/button";
import "./collection-empty.css";
import { leafOf, parentOf } from "@/components/move-deck";
import { DeckIcon } from "@/components/deck-icon";
import { hasPicture } from "@/lib/deck-icons";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { fmtDate as formatDate, fmtNumber, fmtPercent, t as tr, useI18n } from "@/lib/i18n";
import { EXIT_MS, prefersReducedMotion, usePresence, useRetainedValue } from "@/lib/motion-presence";

const enc = encodeURIComponent;
const n = (x: number) => fmtNumber(x);
const cardsTxt = (x: number) => tr("decks.common.cardsCount", { count: x, n: n(x) });
const pct = (r: number) => fmtPercent(r, { maximumFractionDigits: 0 });
const DAY = 86400_000;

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
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>(() => (localStorage.getItem("etude.archiveSort") as Sort) || "recent");
  const [open, setOpen] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<ArchivedDeck[] | null>(null);
  const [leaving, setLeaving] = useState<Set<string>>(new Set());

  const rootRef = useRef<HTMLDivElement>(null);
  const loadVersion = useRef(0);
  const reload = async () => {
    const version = ++loadVersion.current;
    setLoadError(null);
    try {
      const decks = await api.archive();
      if (version !== loadVersion.current) return;
      setList(decks);
      // A partial bulk delete or a restore in another window can shrink the confirmation.
      const byName = new Map(decks.map((d) => [d.name, d]));
      setDeleting((pending) => {
        const remaining = pending?.flatMap((d) => {
          const current = byName.get(d.name);
          return current?.id === d.id ? [current] : [];
        });
        return remaining?.length ? remaining : null;
      });
      setSel((current) => new Set([...current].filter((name) => byName.has(name))));
      setOpen((current) => current && byName.has(current) ? current : null);
    } catch (e) {
      if (version === loadVersion.current) setLoadError((e as Error).message);
    }
  };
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
    if (!prefersReducedMotion()) await new Promise((r) => setTimeout(r, 220));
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
            } catch (e) {
              toast.error((e as Error).message);
            } finally {
              await reload();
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
      if (e.defaultPrevented || e.isComposing || deleting || e.key !== "Escape") return;
      if (rootRef.current?.closest("[inert], .notes-split.is-multi .note-pane:not(.is-focus)")) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable], [role=dialog], [role=alertdialog], [role=menu], [role=listbox]")) return;
      if (open) setOpen(null);
      else if (selecting) { setSelecting(false); setSel(new Set()); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, selecting, deleting]);

  return (
    <div ref={rootRef} className="archive-root" data-open={drawer || undefined}>
    <Page className={cn("archive-page max-w-[69rem] sm:pt-5", selecting && "pb-28 sm:pb-28")}>
      {!!list?.length && (
        <button onClick={() => navigate("/?library=1")} className="-ml-2 mb-1 inline-flex h-11 items-center gap-1 rounded-full px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
          <ChevronLeft className="size-4" />{t("decks.common.decks")}
        </button>
      )}
      <header className="catalog-heading">
        <div>
          <h1>{t("decks.common.archive")}</h1>
          {!!list?.length && <p>{t("decks.archive.subtitle", { count: list.length, n: n(list.length), cards: cardsTxt(total) })}</p>}
        </div>
        {!!list?.length && (
          <div className="archive-tools">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="archive-sort" aria-label={t("decks.archive.sortAria")}>
                  <ArrowDownUp className="size-4" />
                  {t(SORTS.find(([k]) => k === sort)?.[1] ?? SORTS[0][1])}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t("decks.archive.sortBy")}</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={sort} onValueChange={(v) => setSort(v as Sort)}>
                  {SORTS.map(([k, key]) => <DropdownMenuRadioItem key={k} value={k} className="min-h-9 pointer-coarse:min-h-11">{t(key)}</DropdownMenuRadioItem>)}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <button aria-pressed={selecting} onClick={() => { setSelecting(!selecting); setSel(new Set()); }}>
              {selecting ? <Check size={16} /> : <ListChecks size={16} />}
              {selecting ? t("decks.common.done") : t("decks.archive.select")}
            </button>
          </div>
        )}
      </header>

      {loadError != null ? (
        <div role="alert" className="flex items-center gap-3 py-4 text-sm text-destructive">
          {loadError} <Button variant="outline" onClick={reload}>{t("compose.retry")}</Button>
        </div>
      ) : !list && <div className="et-shimmer h-48 rounded-[24px]" />}
      {list && list.length === 0 && <ArchiveEmpty />}

      {sorted.length > 0 && (
        <div role="list" aria-label={t("decks.archive.listAria")} data-loaded-fade className="archive-grid">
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
      {list && list.length > 0 && <p className="mt-8 border-t border-[var(--et-hairline)] pt-5 text-center text-sm text-pretty text-muted-foreground">{t("decks.archive.reassurance")}</p>}

      {selecting && !!list?.length && (
        <div className="fixed inset-x-0 bottom-[calc(var(--tabbar-h,0px)+1rem)] z-40 flex justify-center px-4">
          <div className="et-glass-popover flex w-full max-w-[34rem] items-center gap-1 rounded-full p-2 pl-4" role="toolbar" aria-label={t("decks.archive.selectedToolbarAria")}>
            <span className="min-w-0 flex-1 truncate text-[14.5px] font-medium">
              {chosen.length
                ? t("decks.archive.selectedSummary", { n: n(chosen.length), cards: cardsTxt(chosen.reduce((a, d) => a + d.cards, 0)) })
                : t("decks.archive.tapToSelect")}
            </span>
            <button className="lib-primary inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-[14px] font-semibold disabled:opacity-50" disabled={!chosen.length || busy} onClick={() => restore(chosen)}><ArchiveRestore className="size-4" />{t("decks.common.restore")}</button>
            <button className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-[14px] font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-40" disabled={!chosen.length || busy} onClick={() => setDeleting(chosen)} aria-label={t("decks.archive.deleteForGoodAria")}><Trash2 className="size-4" />{!phone && t("decks.common.delete")}</button>
            <button className="flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-accent" onClick={() => { setSelecting(false); setSel(new Set()); }} aria-label={t("decks.archive.stopSelectingAria")}><X className="size-4" /></button>
          </div>
        </div>
      )}

      {phone && (
        <Sheet open={Boolean(openDeck)} onOpenChange={(o) => !o && setOpen(null)}>
          <SheetContent side="bottom" showCloseButton={false} className="archive-detail max-h-[88dvh] overflow-y-auto rounded-t-3xl px-5 pt-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            {shownSheetDeck && (
              <>
                <DetailHeader d={shownSheetDeck} sheet onClose={() => setOpen(null)} />
                <Body d={shownSheetDeck} busy={busy} onRestore={() => openDeck && restore([openDeck])} onDelete={() => openDeck && setDeleting([openDeck])} />
              </>
            )}
          </SheetContent>
        </Sheet>
      )}

      {drawerPresence.mounted && shownDrawerDeck && (
        <aside
          {...drawerPresence.props}
          className="archive-drawer archive-detail fixed inset-y-0 z-30 overflow-y-auto px-6 pt-6 pb-28"
          style={{ right: "var(--agent-offset, 0px)" }}
          aria-label={leafOf(shownDrawerDeck.name)}
        >
          <DetailHeader d={shownDrawerDeck} onClose={() => setOpen(null)} />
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
    <section className="collection-empty">
      <h2>{t("decks.archive.emptyTitle")}</h2>
      <div className="collection-empty-actions">
        <Button onClick={() => navigate("/?library=1")}><ChevronLeft aria-hidden />{t("shell.errorBoundary.backToDecks")}</Button>
      </div>
    </section>
  );
}

function Artwork({ d, size }: { d: ArchivedDeck; size: number }) {
  return hasPicture(d.icon) ? <DeckIcon icon={d.icon} size={size} className="archive-art" /> : (
    <span className="archive-fallback" style={{ width: size, height: size }} aria-hidden><Archive strokeWidth={1.4} /></span>
  );
}

function DetailHeader({ d, sheet, onClose }: { d: ArchivedDeck; sheet?: boolean; onClose(): void }) {
  const { t } = useI18n();
  const Title = sheet ? SheetTitle : "h2";
  const Description = sheet ? SheetDescription : "p";
  const count = d.subdecks.length;
  return (
    <header className="archive-detail-head">
      <Artwork d={d} size={52} />
      <div className="min-w-0 flex-1 wrap-anywhere">
        {parentOf(d.name) && <div className="text-[13px] text-muted-foreground">{parentOf(d.name).split("::").join(" › ")} ›</div>}
        <Title className="text-2xl leading-tight font-[540] tracking-tight">{leafOf(d.name)}</Title>
        <Description className="mt-1 text-sm text-muted-foreground">
          {count ? t("decks.archive.cardsAndSubdecks", {
            cards: cardsTxt(d.cards), subdecks: t("decks.common.subdecksCount", { count, n: n(count) }),
          }) : cardsTxt(d.cards)}
        </Description>
      </div>
      <button className="flex size-11 shrink-0 items-center justify-center self-start rounded-full bg-foreground/[.05] text-muted-foreground hover:bg-accent hover:text-foreground" onClick={onClose} aria-label={t("decks.common.close")} title={t("decks.archive.closeTitle")}><X className="size-4" /></button>
    </header>
  );
}
function Tile({ d, phone, open, selecting, checked, leaving, onOpen, onRestore, onDelete }: {
  d: ArchivedDeck; phone: boolean; open: boolean; selecting: boolean; checked: boolean; leaving: boolean;
  onOpen(): void; onRestore(): void; onDelete(): void;
}) {
  const { t } = useI18n();
  const parent = parentOf(d.name);
  return (
    <div role="listitem" data-archived={d.name} className={cn("archive-tile", open && "on", checked && "chk", leaving && "lib-out")}>
      <button
        className="archive-entry"
        onClick={onOpen}
        aria-pressed={selecting ? checked : undefined}
        aria-expanded={selecting ? undefined : open}
        aria-label={selecting ? t("decks.archive.selectDeckAria", { name: leafOf(d.name) }) : undefined}
      >
        <span className="mb-3 flex items-start justify-between">
          <Artwork d={d} size={phone ? 44 : 50} />
          {selecting && <span className="archive-check" aria-hidden>{checked && <Check size={15} strokeWidth={2.5} />}</span>}
        </span>
        {parent && <span className="truncate text-[13px] text-muted-foreground">{leafOf(parent)} ›</span>}
        <span className="line-clamp-2 text-[17px] leading-snug font-[570] tracking-tight wrap-anywhere" title={d.name}>{leafOf(d.name)}</span>
        <span className="archive-meta">
          <span>{cardsTxt(d.cards)}</span>
          {d.lastReview && <span>{studiedAgo(d.lastReview)}</span>}
        </span>
        <span className="archive-recall" title={t("decks.archive.recallTooltip")}>
          <span className="archive-meter" aria-hidden>
            {Array.from({ length: 24 }, (_, i) => <i key={i} className={i < Math.round((d.recall ?? 0) * 24) ? "lit" : undefined} />)}
          </span>
          {d.recall == null ? t("decks.archive.neverStudied") : rich(t("decks.archive.stillKnown", { pct: "\0" }), <b className="font-semibold text-foreground">{pct(d.recall)}</b>)}
        </span>
      </button>
      {!selecting && <RowMenu d={d} onRestore={onRestore} onDelete={onDelete} />}
    </div>
  );
}

function RowMenu({ d, onRestore, onDelete }: { d: ArchivedDeck; onRestore(): void; onDelete(): void }) {
  const { t } = useI18n();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="archive-menu absolute top-2 right-2 flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={t("decks.actions.moreFor", { name: leafOf(d.name) })}><MoreHorizontal className="size-4" /></button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem className="min-h-9 pointer-coarse:min-h-11" onClick={onRestore}><ArchiveRestore />{t("decks.common.restore")}</DropdownMenuItem>
        <DropdownMenuItem className="min-h-9 pointer-coarse:min-h-11" onClick={() => navigate(`/deck?name=${enc(d.name)}`)}><SearchCode />{t("decks.archive.openDeck")}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="min-h-9 pointer-coarse:min-h-11" variant="destructive" onClick={onDelete}><Trash2 />{t("decks.common.deleteForGoodEllipsis")}</DropdownMenuItem>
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
        <div className="archive-stage">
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
      <div className="archive-vitals">
        <Fact label={t("decks.archive.factLastStudied")} value={d.lastReview ? fmtDate(d.lastReview) : t("decks.archive.never")} />
        <Fact label={t("decks.detail.cardsLabel")} value={n(d.cards)} />
        <Fact label={t("decks.archive.factDueIfRestored")} value={n(d.due)} />
      </div>
      {d.subdecks.length > 0 && (
        <div className="archive-subdecks">
          {d.subdecks.map((s) => (
            <span key={s.name} className="flex max-w-full items-center gap-2 rounded-full border border-[var(--et-tile-border)] px-3 py-1.5 text-sm wrap-anywhere">{leafOf(s.name)}<i className="text-muted-foreground not-italic tabular">{n(s.cards)}</i></span>
          ))}
        </div>
      )}
      <div className="mt-6 flex flex-wrap gap-2.5">
        <button className="inline-flex min-h-11 flex-auto bg-primary px-4 text-primary-foreground hover:opacity-90 items-center justify-center gap-2 rounded-full text-[15px] font-semibold disabled:opacity-50" disabled={busy} onClick={onRestore}><ArchiveRestore className="size-4" />{t("decks.common.restore")}</button>
        <button className="inline-flex min-h-11 flex-auto border border-[var(--et-tile-border)] px-4 hover:bg-accent items-center justify-center gap-2 rounded-full text-[15px] font-semibold" onClick={() => navigate(`/deck?name=${enc(d.name)}&tab=cards`)}><SearchCode className="size-4" />{t("decks.archive.seeCards")}</button>
      </div>
      <div className="mt-2 flex justify-center">
        <button className="inline-flex min-h-11 items-center rounded-full px-3 text-sm text-muted-foreground hover:text-destructive hover:underline" onClick={onDelete}>{t("decks.common.deleteForGoodEllipsis")}</button>
      </div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="archive-kicker">{label}</div>
      <div className="mt-1 text-xl leading-tight font-[520] tracking-tight">{value}</div>
    </div>
  );
}

/** Predicted recall from the last review to some weeks ahead: solid up to today, dashed after. */
function Curve({ d }: { d: ArchivedDeck }) {
  const { t } = useI18n();
  const W = 340, H = 184, pl = 44, pr = 8, pt = 29, pb = 27;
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
  const ticks = [1, .75, .5, .25, 0].filter((r) => r >= lo);
  const pin = X(0);
  const history = path([...past, { days: 0, recall: now }]);
  return (
    <figure>
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="archive-kicker">{t("decks.archive.curveHeading")}</span>
        <span className="text-[13px] font-medium">{note}</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full font-mono" role="img" aria-label={t("decks.archive.curveAria", { pct: pct(now), note })}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pl} x2={W - pr} y1={Y(tick)} y2={Y(tick)} stroke="var(--et-tile-border)" />
            <text x={pl - 8} y={Y(tick) + 4} textAnchor="end" fontSize="11" fill="var(--muted-foreground)">{pct(tick)}</text>
          </g>
        ))}
        <path d={`${history} V${H - pb} H${pl} Z`} fill="var(--archive-ink)" opacity=".09" />
        <path d={history} fill="none" stroke="var(--archive-ink)" strokeWidth="2.3" strokeLinecap="round" />
        <path d={path(future)} fill="none" stroke="var(--muted-foreground)" strokeWidth="1.8" strokeDasharray="4 4" />
        {/* Separate label bands keep the pin readable even at 100% or at the left edge. */}
        <line x1={pin} x2={pin} y1={pt - 6} y2={H - pb + 4} stroke="currentColor" strokeOpacity=".5" />
        <circle cx={pin} cy={Y(now)} r="5" fill="var(--archive-stage)" stroke="currentColor" strokeWidth="2" />
        <text x={pin} y="14" textAnchor="middle" fontSize="13" fontWeight="600" fill="currentColor">{pct(now)}</text>
        <text x={pin} y={H - 6} textAnchor="middle" fontSize="11" fill="currentColor">{t("decks.archive.todayAxis")}</text>
      </svg>
    </figure>
  );
}
