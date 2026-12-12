// Browse (Etude 3): every card in a sortable table; the picked card opens in a drawer on the right.
// Phones show a list, then the card as its own page. An empty library is one page without the table.
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, FolderInput, MoreHorizontal, Pause, Play, Plus, RotateCcw, Search, Tag, Trash2, Upload, X, Archive, ArchiveRestore } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { groupItems, ItemEditor, MoveDialog, NewItemDialog, ORDERS, TagDialog, type ItemRowData } from "@/components/item-editor";
import { daysWords } from "@/components/item-memory";
import { builtinTypeName } from "@/components/type-editor/starter";
import { useImportPicker } from "@/pages/decks";
import { api, relative, type DeckNode, type SearchRow, type TypeSummary } from "@/lib/api";
import { DeckIcon } from "@/components/deck-icon";
import { useLocation, useReplaceRoute } from "@/lib/router";
import { useLongPress, usePhone } from "@/lib/phone";
import { useNarrow } from "@/lib/device";
import { PhoneBrowseNav } from "@/components/phone-shell";
import { cn } from "@/lib/utils";
import { track } from "@/lib/telemetry";
import { useScreenLines } from "@/lib/screen";
import { fmtDateTime, fmtFixedPercent, fmtNumber, useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";
import { startDragResize } from "@/lib/drag-resize";

const PAGE = 200;
const ROW_HEIGHT = 44;
const VIRTUALIZE_THRESHOLD = 100;
const VIRTUAL_OVERSCAN = 12;
type ColTier = "xs" | "sm" | "md" | "lg";
const colTierOf = (w: number): ColTier => (w < 460 ? "xs" : w < 640 ? "sm" : w < 840 ? "md" : "lg");
/** iPad widths, landscape included, and narrower desktop windows (phones have their own Browse). */
const TABLET = "(max-width: 1199px)";
const DAY = 86_400_000;

/** Plain-word filters; each adds one term of the search language. */
const CHIPS = [
  ["due", "editor.filter.due", "is:due"],
  ["new", "editor.filter.new", "is:new"],
  ["learning", "editor.filter.learning", "is:learning"],
  ["missed", "editor.filter.oftenMissed", "prop:lapses>=2"],
  ["today", "editor.filter.missedToday", "rated:1:1"],
  ["suspended", "editor.filter.suspended", "is:suspended"],
] as const;

/** Table columns: [key, i18n key, engine sort order, numbers (right-aligned)]. */
const COLS = [
  ["card", "editor.browse.col.card", "title", false],
  ["deck", "editor.browse.col.deck", "deck", false],
  ["type", "editor.browse.col.type", "type", false],
  ["next", "editor.browse.col.next", "due", false],
  ["every", "editor.browse.col.every", "interval", true],
  ["recall", "editor.browse.col.recall", "recall", true],
  ["missed", "editor.browse.col.missed", "lapses", true],
  ["edited", "editor.browse.col.edited", "updated", true],
] as const;
type ColKey = (typeof COLS)[number][0];
/** Columns dropped by default so the table stays succinct inside max-w-5xl; shown if explicitly sorted by them. */
const DEFAULT_HIDDEN = new Set<ColKey>(["every", "missed"]);
const TABLET_HIDDEN = new Set<ColKey>(["deck", "edited", "every", "missed"]);
const NARROW_HIDDEN = new Set<ColKey>(["deck", "edited", "every", "missed", "type"]);

const quote = (s: string) => (/[\s()"]/.test(s) ? `"${s.replace(/"/g, "")}"` : s);

/** The words a search looks for in card text (not field:value terms), for highlighting. */
function searchWords(q: string): string[] {
  const out: string[] = [];
  q.replace(/(-?\S+?:"[^"]*"|-?"[^"]*"|\S+)/g, (m) => (out.push(m), m));
  return out
    .filter((t) => !t.startsWith("-") && t !== "OR" && t !== "or" && !/^[a-z]+:/i.test(t))
    .map((t) => t.replace(/^\(+|\)+$/g, "").replace(/^"|"$/g, "").replace(/\*/g, ""))
    .filter((t) => t.length > 1);
}

function Highlight({ text, words }: { text: string; words: string[] }) {
  if (!words.length) return <>{text}</>;
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "ig");
  return <>{text.split(re).map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : <Fragment key={i}>{p}</Fragment>))}</>;
}

/** When the card comes up next, as a dot and a few words. */
function State({ r }: { r: SearchRow }) {
  const { t } = useI18n();
  const dot = "size-[7px] shrink-0 rounded-full";
  if (r.suspended) return <span className="flex items-center gap-[5px] text-[12.5px] font-semibold text-muted-foreground/70"><i className={cn(dot, "shadow-[inset_0_0_0_1.7px_currentColor]")} />{t("editor.state.suspended")}</span>;
  if (r.state === 0) return <span className="flex items-center gap-[5px] text-[12.5px] font-semibold text-new"><i className={cn(dot, "shadow-[inset_0_0_0_1.7px_currentColor]")} />{t("editor.state.new")}</span>;
  if (r.state === 1 || r.state === 3) return <span className="flex items-center gap-[5px] text-[12.5px] font-semibold text-learn"><i className={cn(dot, "bg-[linear-gradient(90deg,currentColor_50%,transparent_50%)] shadow-[inset_0_0_0_1.7px_currentColor]")} />{t("editor.state.learning")}</span>;
  const left = (new Date(r.due).getTime() - Date.now()) / DAY;
  if (left <= 0) {
    const late = Math.floor(-left);
    return late >= 1
      ? <span className="flex items-center gap-[5px] text-[12.5px] font-semibold text-hard tabular"><i className={cn(dot, "bg-current")} />{t("editor.time.late", { duration: daysWords(late) })}</span>
      : <span className="flex items-center gap-[5px] text-[12.5px] font-semibold text-good"><i className={cn(dot, "bg-current")} />{t("editor.filter.due")}</span>;
  }
  return <span className="flex items-center gap-[5px] text-[12.5px] font-medium text-muted-foreground tabular"><i className={cn(dot, "bg-ring")} />{t("editor.time.inLower", { duration: daysWords(left) })}</span>;
}

function Box({ on, onClick, label, className }: { on: boolean; onClick(e: React.MouseEvent): void; label: string; className?: string }) {
  return (
    <button
      role="checkbox"
      aria-checked={on}
      aria-label={label}
      onClick={onClick}
      className={cn("relative grid size-[18px] shrink-0 place-items-center rounded-[5px] text-background shadow-[inset_0_0_0_1.6px_color-mix(in_oklab,var(--muted-foreground)_55%,transparent)] after:absolute after:-inset-2.5 after:content-['']", on && "bg-foreground shadow-none", className)}
    >
      {on && <Check className="size-3" strokeWidth={3} />}
    </button>
  );
}

function Row({ r, typeName, words, active, checked, selecting, dirty, phone, tablet, onOpen, onToggle }: { r: ItemRowData; typeName: string; words: string[]; active: boolean; checked: boolean; selecting: boolean; dirty: boolean; phone: boolean; tablet: boolean; onOpen(): void; onToggle(): void }) {
  const { t } = useI18n();
  const { handlers, held } = useLongPress(onToggle);
  const parts = r.deck.split("::");
  return (
    <div
      data-item-row
      data-id={r.itemId}
      aria-current={active || undefined}
      onClick={(e) => {
        if (held()) return;
        if (e.metaKey || e.ctrlKey || e.shiftKey || (phone && selecting)) return onToggle();
        onOpen();
      }}
      {...(phone ? handlers : {})}
      className={cn(
        "browse-row group relative flex cursor-pointer items-start gap-3 rounded-xl py-3 pr-3.5 pl-3 select-none",
        phone ? "rounded-none px-1 py-3.5 [-webkit-touch-callout:none] active:bg-secondary [&+&]:before:absolute [&+&]:before:inset-x-1 [&+&]:before:top-0 [&+&]:before:h-px [&+&]:before:bg-border" : "hover:bg-secondary",
        active && !phone && "bg-accent hover:bg-accent",
      )}
    >
      {selecting && <Box on={checked} className="mt-0.5" label={t("editor.common.select")} onClick={(e) => { e.stopPropagation(); onToggle(); }} />}
      <div className={cn("min-w-0 flex-1", r.suspended && "opacity-50")}>
        <div className="line-clamp-2 text-[15px] leading-[1.35] font-[550] [overflow-wrap:anywhere]">
          {r.title ? <Highlight text={r.title} words={words} /> : <span className="text-muted-foreground">{r.itemId}</span>}
          {dirty && <i className="ml-1.5 inline-block size-1.5 rounded-full bg-hard align-middle" title={t("editor.common.unsavedChanges")} />}
        </div>
        <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[12.5px] text-muted-foreground">
          <span className={cn("min-w-0 truncate", r.tags.length > 0 && !tablet && "max-w-[55%]")}>{parts[parts.length - 1]}</span>
          <span className="shrink-0 text-muted-foreground/50">·</span>
          <span className="shrink-0">{typeName}</span>
          {r.faces > 1 && <><span className="shrink-0 text-muted-foreground/50">·</span><span className="shrink-0 tabular">{t("editor.common.cardCount", { count: r.faces, n: fmtNumber(r.faces) })}</span></>}
          {r.tags.length > 0 && !tablet && <span className="min-w-0 flex-1 truncate"><span className="mr-1.5 text-muted-foreground/50">·</span>{r.tags.join(", ")}</span>}
        </div>
      </div>
      <div className={cn("flex min-w-[62px] shrink-0 flex-col items-end gap-1 pt-px", r.suspended && "opacity-70")}>
        <State r={r} />
        {r.lapses >= 2 && <span className="text-xs font-medium whitespace-nowrap text-muted-foreground">{t("editor.browse.missedTimes", { n: fmtNumber(r.lapses) })}</span>}
      </div>
    </div>
  );
}

const TableRow = memo(function TableRow({ r, typeName, icon, words, active, checked, selecting, dirty, cols, lastCol, onOpen, onToggle }: { r: ItemRowData; typeName: string; icon: string | null; words: string[]; active: boolean; checked: boolean; selecting: boolean; dirty: boolean; cols: Set<ColKey>; lastCol: ColKey; onOpen(): void; onToggle(): void }) {
  const { t } = useI18n();
  const parts = r.deck.split("::");
  const R = r.retrievability;
  const td = "h-[44px] px-2.5 shadow-[inset_0_-1px_0_var(--et-hairline)] whitespace-nowrap overflow-hidden text-ellipsis max-w-0";
  const none = <span className="text-muted-foreground/50">–</span>;
  return (
    <tr
      data-item-row
      data-id={r.itemId}
      aria-current={active || undefined}
      aria-selected={active}
      onClick={(e) => (e.metaKey || e.ctrlKey || e.shiftKey ? onToggle() : onOpen())}
      className={cn("browse-tr group cursor-pointer select-none", active && "on", r.suspended && "text-muted-foreground/70")}
    >
      <td className="h-[44px] w-[28px] px-0 pl-1 shadow-[inset_0_-1px_0_var(--et-hairline)]">
        <Box on={checked} label={t("editor.common.select")} className={cn("transition-opacity", !(selecting || checked) && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100")} onClick={(e) => { e.stopPropagation(); onToggle(); }} />
      </td>
      <td className={cn(td, "pl-0 pr-3 text-[14px] font-[540]", lastCol === "card" && "pr-0", !r.suspended && "text-foreground")} title={r.title || r.itemId}>
        {r.title ? <Highlight text={r.title} words={words} /> : <span className="text-muted-foreground">{r.itemId}</span>}
        {dirty && <i className="ml-1.5 inline-block size-1.5 rounded-full bg-hard align-middle" title={t("editor.common.unsavedChanges")} />}
      </td>
      {cols.has("deck") && (
        <td className={cn(td, "text-[13px] text-muted-foreground", lastCol === "deck" && "pr-0")} title={parts.join(" › ")}>
          <span className="flex min-w-0 items-center gap-1.5">{icon && <DeckIcon icon={icon} size={17} className="shrink-0" />}<span className="truncate">{parts[parts.length - 1]}</span></span>
        </td>
      )}
      {cols.has("type") && <td className={cn(td, "text-[13px] text-muted-foreground", lastCol === "type" && "pr-0")} title={typeName}>{typeName}{r.faces > 1 && <span className="text-muted-foreground/60"> · {r.faces}</span>}</td>}
      <td className={cn(td, lastCol === "next" && "pr-0")}><State r={r} /></td>
      {cols.has("every") && <td className={cn(td, "text-right text-[13px] text-muted-foreground tabular", lastCol === "every" && "pr-0")}>{r.interval != null && r.interval > 0 ? daysWords(r.interval) : none}</td>}
      <td className={cn(td, "text-right text-[13px] tabular", lastCol === "recall" && "pr-0")}>{R != null && r.state !== 0 ? <span className={cn("font-semibold", R < 0.85 ? "text-hard" : "text-foreground")}>{fmtFixedPercent(R, 0)}</span> : none}</td>
      {cols.has("missed") && <td className={cn(td, "text-right text-[13px] tabular", lastCol === "missed" && "pr-0", r.lapses >= 2 ? "font-semibold text-learn" : r.lapses ? "text-foreground" : "text-muted-foreground/50")}>{r.lapses}</td>}
      {cols.has("edited") && <td className={cn(td, "text-right text-[12.5px] text-muted-foreground tabular", lastCol === "edited" && "pr-0")} title={fmtDateTime(r.updated)}>{r.updated ? relative(r.updated) : ""}</td>}
    </tr>
  );
});

function Blank({ plus, className }: { plus?: boolean; className?: string }) {
  // Three stacked blank cards: the empty-state drawing.
  return (
    <div className={cn("relative h-[126px] w-[180px]", className)} aria-hidden>
      <i className="absolute inset-x-5 top-0 h-[70%] rotate-[-6deg] rounded-xl bg-secondary shadow-[0_0_0_1px_var(--border)]" />
      <i className="absolute inset-x-3 top-2 h-[74%] rotate-[4deg] rounded-xl bg-secondary shadow-[0_0_0_1px_var(--border)]" />
      <i className="browse-paper absolute inset-x-0 top-5 grid h-[78%] place-items-center text-muted-foreground">{plus && <Plus className="size-7 opacity-60" />}</i>
    </div>
  );
}

export function BrowsePage({ initialQuery, openItem }: { initialQuery: string; openItem: string | null }) {
  const { t, locale } = useI18n();
  // Usage count (only when the person turned usage stats on).
  useEffect(() => track("browse.open"), []);
  const phone = usePhone();
  // Room for the table's columns on a narrow desktop window (content, so by width).
  // Below 740 the sidebar is a rail (App.tsx), and iPads (744 and up) keep the columns they had.
  const narrowCols = useNarrow(740);
  const tiny = useNarrow(600);
  const [tablet, setTablet] = useState(() => !phone && matchMedia(TABLET).matches);
  useEffect(() => {
    const m = matchMedia(TABLET);
    const h = () => setTablet(!phone && m.matches);
    h();
    m.addEventListener("change", h);
    return () => m.removeEventListener("change", h);
  }, [phone]);

  const [query, setQuery] = useState(initialQuery);
  const [chips, setChips] = useState<Set<string>>(new Set());
  const [deckF, setDeckF] = useState("");
  const [typeF, setTypeF] = useState("");
  const [order, setOrder] = useState("relevance");
  const [reverse, setReverse] = useState(false);
  const [rows, setRows] = useState<SearchRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(openItem);
  const [dirtyId, setDirtyId] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [decks, setDecks] = useState<DeckNode[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [types, setTypes] = useState<TypeSummary[]>([]);
  const [library, setLibrary] = useState<number | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [tagOpen, setTagOpen] = useState(false);
  const [confirm, setConfirm] = useState<null | "delete" | "reset">(null);
  const shownConfirm = useRetainedValue(confirm ? { kind: confirm, count: checked.size } : null);
  const desktopDrawerOpen = !phone && Boolean(selected);
  const drawerPresence = usePresence(desktopDrawerOpen, EXIT_MS.drawer);
  const shownDrawerId = useRetainedValue(desktopDrawerOpen ? selected : null, drawerPresence.mounted);
  const bulkOpen = selecting && checked.size > 0;
  const bulkPresence = usePresence(bulkOpen, EXIT_MS.bar);
  const shownBulkCount = useRetainedValue(bulkOpen ? checked.size : null, bulkPresence.mounted) ?? 0;
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // The card drawer's width: dragged by its left edge via rAF DOM updates, remembered per device size, double-click resets.
  const drawerRef = useRef<HTMLElement>(null);
  const resizeHandleRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef<HTMLDivElement | null>(null);
  const pageWRef = useRef<number>(typeof window !== "undefined" ? window.innerWidth : 1200);
  const [pageEl, setPageEl] = useState<HTMLDivElement | null>(null);
  const setPageNode = useCallback((el: HTMLDivElement | null) => {
    rootRef.current = el;
    pageRef.current = el;
    setPageEl(el);
  }, []);
  const wKey = () => `etude.browse.drawer.${tablet ? "tablet" : "desktop"}`;
  const [colTier, setColTier] = useState<ColTier>(() => colTierOf(typeof window !== "undefined" ? window.innerWidth : 1200));
  const [savedW, setSavedW] = useState<number | null>(() => Number(localStorage.getItem(`etude.browse.drawer.${matchMedia(TABLET).matches ? "tablet" : "desktop"}`)) || null);
  useEffect(() => setSavedW(Number(localStorage.getItem(wKey())) || null), [tablet]);
  useEffect(() => {
    if (!pageEl) return;
    const sync = (w: number) => {
      if (w <= 0) return;
      pageWRef.current = w;
      const next = colTierOf(w);
      setColTier((prev) => (prev === next ? prev : next));
    };
    sync(pageEl.clientWidth);
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentBoxSize?.[0]?.inlineSize ?? pageEl.clientWidth);
      sync(w);
    });
    ro.observe(pageEl);
    return () => ro.disconnect();
  }, [pageEl]);
  const minW = 420;
  const maxGap = tablet ? 220 : 320;
  const clampDrawerW = (w: number) => {
    const pw = pageRef.current?.clientWidth || pageWRef.current || 1200;
    const maxW = Math.max(minW, pw - maxGap);
    return Math.round(Math.min(maxW, Math.max(minW, w)));
  };
  const drawerWExpr = savedW != null
    ? `clamp(${minW}px, ${savedW}px, max(${minW}px, calc(100% - ${maxGap}px)))`
    : `clamp(${minW}px, ${tablet ? "66%" : "60%"}, max(${minW}px, calc(100% - ${maxGap}px)))`;
  const approxDrawerW = clampDrawerW(savedW ?? Math.round((pageWRef.current || 1200) * (tablet ? 0.66 : 0.6)));
  const setDrawerW = (w: number | null) => {
    const clamped = w == null ? null : clampDrawerW(w);
    setSavedW(clamped);
    try { clamped == null ? localStorage.removeItem(wKey()) : localStorage.setItem(wKey(), String(clamped)); } catch {}
  };
  const resizeCleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => resizeCleanup.current?.(), []);
  const startResize = (e: React.PointerEvent) => {
    if (e.button > 0) return;
    e.preventDefault();
    resizeCleanup.current?.();
    const drawer = drawerRef.current;
    const handle = resizeHandleRef.current;
    const startW = drawer ? Math.round(drawer.getBoundingClientRect().width) : approxDrawerW;
    document.body.classList.add("browse-resizing");
    const applyDom = (w: number) => {
      if (drawer) drawer.style.width = `${w}px`;
      if (handle) handle.style.right = `${w - 6}px`;
    };
    resizeCleanup.current = startDragResize({
      startCoord: e.clientX,
      startSize: startW,
      direction: -1,
      cursor: "col-resize",
      clamp: clampDrawerW,
      onFrame: applyDom,
      onCommit: (w) => {
        resizeCleanup.current = null;
        document.body.classList.remove("browse-resizing");
        setDrawerW(w);
      },
      onCancel: () => {
        resizeCleanup.current = null;
        document.body.classList.remove("browse-resizing");
        if (drawer) drawer.style.width = drawerWExpr;
        if (handle) handle.style.right = `calc(${drawerWExpr} - 6px)`;
      },
      onCleanup: () => {
        resizeCleanup.current = null;
        document.body.classList.remove("browse-resizing");
      },
    });
  };

  const fullQuery = useMemo(() => {
    const extra = [...CHIPS.filter(([k]) => chips.has(k)).map(([, , q]) => q), deckF && `deck:${quote(deckF)}`, typeF && `type:${quote(typeF)}`].filter(Boolean);
    if (!extra.length) return query;
    return [query.trim() ? `(${query.trim()})` : "", ...extra].filter(Boolean).join(" ");
  }, [query, chips, deckF, typeF]);
  const filtered = chips.size > 0 || !!deckF || !!typeF;

  const [loadingMore, setLoadingMore] = useState(false);
  const runSeq = useRef(0);
  const run = useCallback(async (q = fullQuery, targetCount = PAGE) => {
    const seq = ++runSeq.current;
    try {
      const collected: SearchRow[] = [];
      const seen = new Set<number>();
      let offset = 0;
      let totalCount = 0;
      while (offset < targetCount) {
        const chunk = Math.min(PAGE, targetCount - offset);
        const r = await api.search(q, { limit: chunk, offset, order, reverse });
        if (runSeq.current !== seq) return;
        totalCount = r.total;
        for (const row of r.rows) {
          if (!seen.has(row.cardId)) {
            seen.add(row.cardId);
            collected.push(row);
          }
        }
        offset += r.rows.length;
        if (r.rows.length < chunk || offset >= r.total) break;
      }
      if (runSeq.current !== seq) return;
      setRows(collected);
      setTotal(totalCount);
      setError(null);
    } catch (e) {
      if (runSeq.current !== seq) return;
      setError((e as Error).message);
    } finally {
      if (runSeq.current === seq) setLoaded(true);
    }
  }, [fullQuery, order, reverse]);
  const loadMore = useCallback(async () => {
    if (loadingMore || rows.length >= total) return;
    const seq = runSeq.current;
    setLoadingMore(true);
    try {
      const r = await api.search(fullQuery, { limit: PAGE, offset: rows.length, order, reverse });
      if (runSeq.current !== seq) return;
      setTotal(r.total);
      setRows((prev) => {
        const seen = new Set(prev.map((x) => x.cardId));
        const next = [...prev];
        for (const row of r.rows) {
          if (!seen.has(row.cardId)) {
            seen.add(row.cardId);
            next.push(row);
          }
        }
        return next;
      });
      setError(null);
    } catch (e) {
      if (runSeq.current !== seq) return;
      setError((e as Error).message);
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, rows.length, total, fullQuery, order, reverse]);
  const refresh = () => run(fullQuery, Math.max(PAGE, rows.length));

  useEffect(() => {
    const t = setTimeout(() => void run(fullQuery), 180);
    return () => {
      clearTimeout(t);
      runSeq.current++;
    };
  }, [fullQuery, order, reverse, run]);

  const { path: locPath, params: locParams } = useLocation();
  const replaceRoute = useReplaceRoute();
  const locUrlRef = useRef("");
  locUrlRef.current = locPath + (locParams.toString() ? `?${locParams}` : "");

  useEffect(() => {
    const p = new URLSearchParams();
    if (query) p.set("q", query);
    if (selected) p.set("item", selected);
    const url = `/browse${p.toString() ? `?${p}` : ""}`;
    if (locUrlRef.current !== url) replaceRoute(url);
  }, [query, selected, replaceRoute]);

  const reloadMeta = useCallback(() => {
    api.decks().then(setDecks).catch(() => {});
    api.tags().then((t) => setTags(t.map((x) => x.tag))).catch(() => {});
    api.types().then(setTypes).catch(() => {});
    api.search("", { limit: 1 }).then((r) => setLibrary(r.total)).catch(() => {});
  }, []);
  useEffect(() => reloadMeta(), [reloadMeta]);
  const changed = () => { refresh(); reloadMeta(); };
  const importFile = useImportPicker(changed);

  const items = useMemo(() => groupItems(rows), [rows]);
  const words = useMemo(() => searchWords(query), [query]);
  const typeName = useMemo(() => new Map(types.map((item) => [item.id, builtinTypeName(item, t)])), [types, locale, t]);
  const deckNames = useMemo(() => decks.map((d) => d.name), [decks]);
  const deckIconMap = useMemo(() => new Map(decks.map((d) => [d.name, d.icon])), [decks]);

  // Lightweight table row virtualization when items.length > VIRTUALIZE_THRESHOLD.
  const virtualize = !phone && items.length > VIRTUALIZE_THRESHOLD;
  const [virtScroll, setVirtScroll] = useState({ top: 0, height: 800 });
  useEffect(() => {
    const scroller = listRef.current;
    if (!virtualize || !scroller) return;
    let raf = 0;
    const sync = () => {
      raf = 0;
      const top = scroller.scrollTop;
      const height = scroller.clientHeight || 800;
      setVirtScroll((prev) =>
        Math.abs(prev.top - top) < ROW_HEIGHT / 2 && prev.height === height ? prev : { top, height },
      );
    };
    const schedule = () => {
      if (raf === 0) raf = requestAnimationFrame(sync);
    };
    sync();
    scroller.addEventListener("scroll", schedule, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    ro?.observe(scroller);
    return () => {
      if (raf !== 0) cancelAnimationFrame(raf);
      scroller.removeEventListener("scroll", schedule);
      ro?.disconnect();
    };
  }, [virtualize]);

  // The row the arrow keys are on. The drawer opens with Enter or a click and then follows it.
  const [cursor, setCursor] = useState<string | null>(openItem);
  useScreenLines("browse", [`Browse${query ? ` searching "${query}"` : ""}${selected ? `, item ${selected} open in the editor` : ""}`]);

  const toggle = (id: string) => {
    setSelecting(true);
    setChecked((c) => {
      const n = new Set(c);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  };
  const endSelect = () => { setSelecting(false); setChecked(new Set()); };
  const allChecked = items.length > 0 && items.every((r) => checked.has(r.itemId));

  const step = (k: number) => {
    if (!items.length) return;
    let i = items.findIndex((r) => r.itemId === (selected ?? cursor));
    i = i < 0 ? 0 : Math.max(0, Math.min(items.length - 1, i + k));
    const id = items[i].itemId;
    setCursor(id);
    if (selected) setSelected(id);
    requestAnimationFrame(() => {
      const scroller = listRef.current;
      if (!scroller) return;
      const el = scroller.querySelector(`[data-id="${CSS.escape(id)}"]`);
      if (el) {
        el.scrollIntoView({ block: "nearest" });
      } else if (virtualize) {
        const headerH = 36;
        const rowTop = i * ROW_HEIGHT;
        const rowBottom = rowTop + ROW_HEIGHT;
        if (rowTop < scroller.scrollTop) scroller.scrollTop = rowTop;
        else if (rowBottom > scroller.scrollTop + scroller.clientHeight - headerH) {
          scroller.scrollTop = Math.max(0, rowBottom - scroller.clientHeight + headerH);
        }
      }
    });
  };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (rootRef.current?.closest(".notes-split.is-multi .note-pane:not(.is-focus)")) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("[data-agent-panel], [data-minimi-chat], .excalidraw")) return;
      const typing = !!t?.closest("input, textarea, select, [contenteditable=true], .cm-editor");
      const overlay = !!document.querySelector('[role="dialog"]:not([data-state="closed"]), [role="menu"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"])');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (e.key === "Escape" && !overlay) {
        if (typing && t === searchRef.current) {
          e.preventDefault();
          searchRef.current?.blur();
          return;
        }
        if (selecting) {
          e.preventDefault();
          endSelect();
          return;
        }
        if (selected) {
          e.preventDefault();
          setSelected(null);
          return;
        }
        return;
      }
      if (typing || overlay || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "/") { e.preventDefault(); searchRef.current?.focus(); return; }
      if (phone) return;
      if (e.key === "ArrowDown" || e.key === "j") { e.preventDefault(); step(1); return; }
      if (e.key === "ArrowUp" || e.key === "k") { e.preventDefault(); step(-1); return; }
      if (e.key === "Enter" && !selected && cursor && !(t && t.closest("button, a"))) { e.preventDefault(); setSelected(cursor); return; }
      if (e.key === "x" && (selected ?? cursor)) { toggle((selected ?? cursor)!); return; }
      if (e.key === "n") { e.preventDefault(); setCreating(true); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [items, selected, cursor, selecting, phone]);

  // ---------------------------------------------------------------- bulk actions, with Undo where it can be undone
  const ids = [...checked];
  const pickedRows = rows.filter((r) => checked.has(r.itemId));
  const after = (msg: string, undo?: () => Promise<unknown>) => {
    endSelect();
    changed();
    toast.success(msg, undo ? { action: { label: t("editor.common.undo"), onClick: async () => { try { await undo(); changed(); toast(t("editor.common.undone")); } catch (e) { toast.error((e as Error).message); } } } } : undefined);
  };
  const fail = (e: unknown) => toast.error((e as Error).message);
  const bulkMove = async (deck: string) => {
    const was = new Map<string, string[]>();
    for (const r of items) if (checked.has(r.itemId)) was.set(r.deck, [...(was.get(r.deck) ?? []), r.itemId]);
    try {
      await api.bulkItems("move", ids, { deck });
      after(t("editor.browse.movedToast", { count: ids.length, n: fmtNumber(ids.length), deck: deck.split("::").pop() ?? deck }), async () => { for (const [d, list] of was) await api.bulkItems("move", list, { deck: d }); });
    } catch (e) { fail(e); }
  };
  const bulkTag = async (add: string[], remove: string[]) => {
    const had = (tag: string) => items.filter((r) => checked.has(r.itemId) && r.tags.includes(tag)).map((r) => r.itemId);
    const undoRemove = add.map((tag) => [tag, ids.filter((id) => !had(tag).includes(id))] as const);
    const undoAdd = remove.map((tag) => [tag, had(tag)] as const);
    try {
      await api.bulkItems("tag", ids, { add, remove });
      after(t("editor.browse.taggedToast", { count: ids.length, n: fmtNumber(ids.length) }), async () => {
        for (const [tag, list] of undoRemove) if (list.length) await api.bulkItems("tag", list, { add: [], remove: [tag] });
        for (const [tag, list] of undoAdd) if (list.length) await api.bulkItems("tag", list, { add: [tag], remove: [] });
      });
    } catch (e) { fail(e); }
  };
  const bulkSuspend = async (on: boolean) => {
    const cards = pickedRows.filter((r) => r.suspended !== on).map((r) => r.cardId);
    try {
      await api.bulkCards(on ? "suspend" : "unsuspend", cards);
      after(t(on ? "editor.browse.suspendedToast" : "editor.browse.unsuspendedToast", { count: ids.length, n: fmtNumber(ids.length) }), () => api.bulkCards(on ? "unsuspend" : "suspend", cards));
    } catch (e) { fail(e); }
  };
  const bulkArchive = async (on: boolean) => {
    const list = items.filter((r) => checked.has(r.itemId) && r.archived !== on).map((r) => r.itemId);
    try {
      await api.bulkItems(on ? "archive" : "unarchive", list);
      after(t(on ? "editor.browse.archivedToast" : "editor.browse.unarchivedToast", { count: ids.length, n: fmtNumber(ids.length) }), () => api.bulkItems(on ? "unarchive" : "archive", list));
    } catch (e) { fail(e); }
  };
  const bulkReset = async () => {
    try {
      await api.bulkCards("reset", pickedRows.map((r) => r.cardId));
      after(t("editor.browse.resetToast", { count: ids.length, n: fmtNumber(ids.length) }));
    } catch (e) { fail(e); }
  };
  const bulkDelete = async () => {
    try {
      await api.bulkItems("delete", ids);
      if (selected && ids.includes(selected)) setSelected(null);
      after(t("editor.browse.deletedToast", { count: ids.length, n: fmtNumber(ids.length) }));
    } catch (e) { fail(e); }
  };

  // ---------------------------------------------------------------- pieces
  const syntax = /(^|\s|\()-?[a-z]+:/i.test(query);
  const search = (
    <label className={cn("browse-search", phone && "browse-search-phone")} data-has-query={query ? "true" : undefined}>
      <Search className={phone ? "size-[17px]" : "size-[15px]"} />
      <input
        ref={searchRef}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("editor.browse.searchAria")}
        title={t("editor.browse.searchPlaceholder")}
        aria-label={t("editor.browse.searchAria")}
        autoComplete="off"
        spellCheck={false}
        className={cn(syntax && "font-mono text-[13px]")}
      />
      {query && <button type="button" onClick={() => { setQuery(""); searchRef.current?.focus(); }} aria-label={t("editor.common.clearSearch")}><X className="size-3.5" /></button>}
    </label>
  );

  const count = error
    ? <span className="min-w-0 truncate text-destructive">{error}</span>
    : !loaded ? <span className="min-w-0" />
    : <span data-browse-count className={cn("tabular page-fade min-w-0", tiny ? "w-full break-words whitespace-normal" : "whitespace-nowrap")}>{library != null && total !== library ? t("editor.browse.countOfTotal", { count: fmtNumber(total), total: fmtNumber(library) }) : t("editor.common.cardCount", { count: total, n: fmtNumber(total) })}</span>;
  const matchedOrder = ORDERS.find(([v]) => v === order);
  const matchedCol = COLS.find(([, , o]) => o === order);
  const orderLabel = (matchedOrder ? t(`editor.order.${matchedOrder[0]}`) : matchedCol ? t(matchedCol[1]) : t("editor.browse.sorted")) + (reverse ? " ↑" : "");

  const sortMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className={cn("browse-ghost-btn", (order !== "relevance" || reverse) && "text-foreground")}>
          <ArrowUpDown className="size-3.5" />
          {orderLabel}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="text-xs text-muted-foreground">{t("editor.browse.sortBy")}</DropdownMenuLabel>
        {ORDERS.map(([v]) => <DropdownMenuItem key={v} onClick={() => { setOrder(v); setReverse(false); }}>{t(`editor.order.${v}`)}{v === order && <Check className="ml-auto" />}</DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const header = phone ? (
    <header className="mb-3.5 flex items-center justify-between gap-2.5">
      <h1 className="browse-serif text-[30px] leading-[1.08] font-bold tracking-[-0.032em]">{t("editor.browse.title")}</h1>
      <button type="button" className="browse-ghost-btn browse-ghost-icon" onClick={() => setCreating(true)} aria-label={t("editor.browse.newCard")} title={t("editor.browse.newCardTitle")}>
        <Plus className="size-[22px]" />
      </button>
    </header>
  ) : (
    <header className="browse-head-bar">
      <div className="min-w-0">
        <h1>{t("editor.browse.title")}</h1>
      </div>
      <div className="browse-head-actions">
        {library !== 0 && search}
        {items.length > 0 && (
          <button
            type="button"
            className="browse-ghost-btn"
            data-active={selecting || undefined}
            onClick={() => (selecting ? endSelect() : setSelecting(true))}
          >
            {selecting ? t("editor.common.done") : t("editor.common.select")}
          </button>
        )}
        {library !== 0 && sortMenu}
        <button
          type="button"
          className="browse-new-btn"
          onClick={() => setCreating(true)}
          title={t("editor.browse.newCardTitle")}
        >
          <Plus className="size-4" strokeWidth={2.2} />
          <span>{t("editor.browse.newCard")}</span>
        </button>
      </div>
    </header>
  );

  const filterChips = (isPhoneStrip: boolean) => (
    <div className={cn("browse-chips", isPhoneStrip && "browse-chips-phone")} role="group">
      {deckF ? (
        <button type="button" className="browse-chip" data-active="true" onClick={() => setDeckF("")} aria-label={t("editor.browse.clearDeckAria", { deck: deckF })}>
          {deckF.split("::").pop()}
          <X className="size-3" strokeWidth={2.4} />
        </button>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="browse-chip">
              {t("editor.browse.allDecks")}
              <ChevronDown className="size-3.5 opacity-70" strokeWidth={2.1} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
            {decks.filter((d) => !d.archived).map((d) => (
              <DropdownMenuItem key={d.name} onClick={() => setDeckF(d.name)} style={{ paddingLeft: 8 + d.depth * 14 }} className={cn(d.depth > 0 && "text-muted-foreground")}>{d.name.split("::").pop()}</DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {typeF ? (
        <button type="button" className="browse-chip" data-active="true" onClick={() => setTypeF("")}>
          {typeName.get(typeF) ?? typeF}
          <X className="size-3" strokeWidth={2.4} />
        </button>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="browse-chip">
              {t("editor.browse.anyType")}
              <ChevronDown className="size-3.5 opacity-70" strokeWidth={2.1} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
            {types.map((item) => <DropdownMenuItem key={item.id} onClick={() => setTypeF(item.id)}>{builtinTypeName(item, t)}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <span className="mx-1 h-3.5 w-px shrink-0 bg-[var(--et-hairline)]" aria-hidden />
      {CHIPS.map(([k, labelKey]) => (
        <button
          type="button"
          key={k}
          aria-pressed={chips.has(k)}
          className="browse-chip"
          onClick={() => setChips((c) => { const n = new Set(c); n.has(k) ? n.delete(k) : n.add(k); return n; })}
        >
          {t(labelKey)}
        </button>
      ))}
      {filtered && (
        <button
          type="button"
          className="browse-chip"
          onClick={() => { setChips(new Set()); setDeckF(""); setTypeF(""); }}
          aria-label={t("editor.browse.clearSearchAndFilters")}
          title={t("editor.browse.clearSearchAndFilters")}
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );

  const phoneToolbar = (
    <div className="mt-2 flex min-h-10 items-center gap-2 text-[13px] text-muted-foreground">
      {selecting && <Box on={allChecked} label={t("editor.browse.selectAll")} onClick={() => setChecked(allChecked ? new Set() : new Set(items.map((r) => r.itemId)))} />}
      {count}
      <div className="flex-1" />
      {items.length > 0 && (
        <button type="button" className="browse-ghost-btn h-8 px-2.5 text-[13px]" data-active={selecting || undefined} onClick={() => (selecting ? endSelect() : setSelecting(true))}>
          {selecting ? t("editor.common.done") : t("editor.common.select")}
        </button>
      )}
      {sortMenu}
    </div>
  );

  const desktopFilterBar = bulkPresence.mounted ? (
    <div className="mb-3">{bulkBar()}</div>
  ) : (
    <div className="browse-filter-bar">
      {filterChips(false)}
      <div className="shrink-0 text-[12.5px] text-muted-foreground">{count}</div>
    </div>
  );

  function bulkBar() {
    const btn = cn("inline-flex shrink-0 items-center gap-1.5 rounded-full whitespace-nowrap transition-colors hover:bg-[rgb(127_127_127/0.25)]", phone ? "p-2" : tablet ? "px-2 py-1.5" : "px-2.5 py-1.5");
    return (
      <div {...bulkPresence.props} className={cn("browse-fi flex items-center rounded-full bg-foreground py-1 pr-2 pl-4 text-[13px] font-semibold text-background", phone ? "fixed inset-x-3 bottom-[calc(var(--tabbar-h)+12px)] z-30 min-h-14 gap-0 rounded-full shadow-[0_12px_30px_rgb(0_0_0/0.25)]" : cn("min-h-[34px]", tablet ? "gap-0" : "gap-1"))}>
        <b className="mr-auto pr-2 whitespace-nowrap tabular">{t("editor.bulk.selectedCount", { n: fmtNumber(shownBulkCount) })}</b>
        <button type="button" className={btn} onClick={() => setMoveOpen(true)} title={t("editor.common.move")}><FolderInput className="size-4" /></button>
        <button type="button" className={btn} onClick={() => setTagOpen(true)} title={t("editor.common.tags")}><Tag className="size-4" /></button>
        <button type="button" className={btn} onClick={() => bulkSuspend(true)} title={t("editor.common.suspend")}><Pause className="size-4" /></button>
        {!tablet && <button type="button" className={btn} onClick={() => setConfirm("reset")} title={t("editor.common.startOver")}><RotateCcw className="size-4" /></button>}
        <button type="button" className={btn} onClick={() => setConfirm("delete")} title={t("editor.common.delete")}><Trash2 className="size-4" /></button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><button type="button" className={btn} aria-label={t("editor.common.moreActions")}><MoreHorizontal className="size-4" /></button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {tablet && <DropdownMenuItem onClick={() => setConfirm("reset")}><RotateCcw />{t("editor.common.startOver")}</DropdownMenuItem>}
            <DropdownMenuItem onClick={() => bulkSuspend(false)}><Play />{t("editor.common.unsuspend")}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => bulkArchive(true)}><Archive />{t("editor.common.archive")}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => bulkArchive(false)}><ArchiveRestore />{t("editor.common.unarchive")}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <button type="button" className={btn} onClick={endSelect} title={t("editor.browse.doneTitle")} aria-label={t("editor.bulk.clearSelection")}><X className="size-4" /></button>
      </div>
    );
  }

  const noMatch = (
    <div className="flex flex-col items-center gap-2.5 px-5 py-[60px] text-center text-[14.5px] text-muted-foreground max-md:pt-[70px]">
      <h3 className="browse-serif mt-1.5 text-2xl leading-tight text-foreground">{t("editor.browse.noMatchTitle")}</h3>
      <span>{query ? (filtered ? t("editor.browse.noMatchQueryAndFilters", { query }) : t("editor.browse.noMatchQuery", { query })) : t("editor.browse.noMatchFilters")}</span>
      <Button variant="outline" className="mt-2.5 h-10" onClick={() => { setQuery(""); setChips(new Set()); setDeckF(""); setTypeF(""); }}>{t("editor.browse.clearSearchAndFilters")}</Button>
    </div>
  );
  const more = total > rows.length && (
    <div className="flex justify-center py-4">
      <Button variant="outline" disabled={loadingMore} onClick={() => void loadMore()}>{t("editor.browse.showMore", { n: fmtNumber(Math.min(PAGE, total - rows.length)) })}</Button>
    </div>
  );
  const dialogs = (
    <>
      <NewItemDialog open={creating} onOpenChange={setCreating} decks={deckNames} types={types} defaultDeck={deckF || undefined} onCreated={(id) => { setSelected(id); changed(); }} />
      <MoveDialog open={moveOpen} onOpenChange={setMoveOpen} decks={deckNames} onMove={bulkMove} />
      <TagDialog open={tagOpen} onOpenChange={setTagOpen} tags={tags} onApply={bulkTag} />
      <AlertDialog open={Boolean(confirm)} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {shownConfirm?.kind === "delete"
                ? t("editor.browse.deleteCardsTitle", { count: shownConfirm.count, n: fmtNumber(shownConfirm.count) })
                : t("editor.browse.resetCardsTitle", { count: shownConfirm?.count ?? 0, n: fmtNumber(shownConfirm?.count ?? 0) })}
            </AlertDialogTitle>
            <AlertDialogDescription>{shownConfirm?.kind === "delete" ? t("editor.bulk.deleteDesc") : t("editor.browse.resetCardsDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("editor.common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant={shownConfirm?.kind === "delete" ? "destructive" : "default"} onClick={() => confirm && (confirm === "delete" ? bulkDelete() : bulkReset())}>
              {shownConfirm?.kind === "delete" ? t("editor.common.delete") : t("editor.common.startOver")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  // Fills the pane on desktop (under the tab bar) and the window on phones (cancelling main's bottom padding).
  const H = phone ? "h-[calc(100dvh-var(--tabbar-h))] -mb-6" : "h-full";

  // An empty library: one page, no split, search or chips.
  if (library === 0 && !rows.length)
    return (
      <div ref={rootRef} className={cn(H, "overflow-y-auto")}>
        <div className={cn("browse-page mx-auto w-full max-w-5xl pb-24", phone ? "px-5 pt-[calc(0.5rem+env(safe-area-inset-top))]" : "px-4 pt-6 sm:px-8 sm:pt-10")}>
          {header}
          <div className="flex flex-col items-center gap-2.5 px-5 pt-[90px] pb-10 text-center text-[14.5px] text-muted-foreground max-md:pt-[70px]">
            <Blank plus className="mb-1.5 h-[150px] w-[220px]" />
            <h3 className="browse-serif mt-1.5 text-2xl leading-tight text-foreground">{t("editor.browse.emptyTitle")}</h3>
            <span>{t("editor.browse.emptyDesc")}</span>
            <div className="mt-2.5 flex flex-wrap justify-center gap-2.5">
              <Button className="h-10 gap-2 px-5 font-semibold" onClick={() => setCreating(true)}><Plus className="size-4" />{t("editor.browse.newCard")}</Button>
              <Button variant="outline" className="h-10 gap-2 px-5" onClick={importFile}><Upload className="size-4" />{t("editor.common.import")}</Button>
            </div>
          </div>
        </div>
        {dialogs}
      </div>
    );

  // Nothing matches the search: one column with the message under the search.
  if (loaded && !rows.length && !error && library !== 0 && !phone)
    return (
      <div ref={rootRef} className={cn(H, "overflow-y-auto")}>
        <div className="browse-page mx-auto w-full max-w-5xl px-4 pt-6 pb-24 sm:px-8 sm:pt-10">
          {header}{desktopFilterBar}{noMatch}
        </div>
        {dialogs}
      </div>
    );

  const renderEditor = (id: string, interactive: boolean) => (
    <ItemEditor
      key={id}
      id={id}
      gutter={!phone}
      closeX={!phone}
      onBack={() => interactive && setSelected(null)}
      decks={deckNames}
      tags={tags}
      onDirtyChange={(d) => interactive && setDirtyId(d ? id : null)}
      onSaved={() => interactive && changed()}
      onDeleted={() => {
        if (!interactive) return;
        setSelected(null);
        changed();
      }}
      onDuplicate={(newId) => {
        if (!interactive) return;
        setSelected(newId);
        setCursor(newId);
        changed();
      }}
    />
  );

  // Phones: the list, then the card as its own page.
  if (phone)
    return (
      <div ref={rootRef} className={cn(H, "flex min-w-0")}>
        {!selected && (
          <section className="block min-h-0 w-full min-w-0 overflow-y-auto px-5 pt-[calc(0.5rem+env(safe-area-inset-top))] [&>*]:shrink-0">
            <PhoneBrowseNav current="cards" />
            {header}{search}{filterChips(true)}{phoneToolbar}
            <div ref={listRef} className="pb-[150px]" data-rows-fade>
              {items.map((r) => (
                <Row key={r.itemId} r={r} typeName={typeName.get(r.type) ?? r.type} words={words} active={false} checked={checked.has(r.itemId)} selecting={selecting} dirty={dirtyId === r.itemId} phone tablet={false} onOpen={() => setSelected(r.itemId)} onToggle={() => toggle(r.itemId)} />
              ))}
              {loaded && !items.length && !error && noMatch}
              {more}
            </div>
            {bulkPresence.mounted && bulkBar()}
          </section>
        )}
        {selected && <section className="relative min-h-0 min-w-0 flex-1 overflow-y-auto" id="browse-inspector">{renderEditor(selected, true)}</section>}
        {dialogs}
      </div>
    );

  // Desktop and iPad: aligned to Page wide (max-w-5xl), succinct columns; a picked card opens in a drawer on the right.
  const tier: ColTier = pageEl ? colTier : tiny ? "sm" : narrowCols ? "md" : tablet ? "lg" : "lg";
  const isNarrowTier = tier === "xs" || tier === "sm";
  const baseHidden = isNarrowTier ? NARROW_HIDDEN : tier === "md" ? TABLET_HIDDEN : DEFAULT_HIDDEN;
  const cols = new Set<ColKey>(
    COLS.map(([k]) => k).filter((k) => {
      if (!baseHidden.has(k)) return true;
      if (!isNarrowTier && k === "every" && order === "interval") return true;
      if (!isNarrowTier && k === "missed" && order === "lapses") return true;
      return false;
    }),
  );
  const visibleCols = COLS.filter(([k]) => cols.has(k));
  const lastCol = visibleCols[visibleCols.length - 1]?.[0] ?? "card";
  const W: Partial<Record<ColKey, number>> = tier === "xs"
    ? { next: 92, recall: 56 }
    : tier === "sm"
      ? { next: 116, recall: 60 }
      : tier === "md"
        ? { type: 108, next: 118, every: 74, recall: 64, missed: 60 }
        : { deck: 148, type: 110, next: 118, every: 74, recall: 64, missed: 60, edited: 82 };
  const sortBy = (o: string) => {
    if (order === o) setReverse((v) => !v);
    else { setOrder(o); setReverse(false); }
  };
  const iconOf = (deck: string) => deckIconMap.get(deck.split("::")[0]) ?? null;
  const virtStart = virtualize ? Math.max(0, Math.floor(virtScroll.top / ROW_HEIGHT) - VIRTUAL_OVERSCAN) : 0;
  const virtEnd = virtualize ? Math.min(items.length, Math.ceil((virtScroll.top + virtScroll.height) / ROW_HEIGHT) + VIRTUAL_OVERSCAN) : items.length;
  const visibleItems = virtualize ? items.slice(virtStart, virtEnd) : items;
  const topSpacerH = virtStart * ROW_HEIGHT;
  const bottomSpacerH = Math.max(0, (items.length - virtEnd) * ROW_HEIGHT);
  const totalColSpan = visibleCols.length + 1;
  return (
    <div ref={setPageNode} className={cn(H, "relative flex min-w-0")}>
      <section className="browse-page mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col px-4 pt-6 sm:px-8 sm:pt-10 [&>*]:shrink-0">
        {header}{desktopFilterBar}
        <div ref={listRef} className={cn("browse-tw mt-0.5 min-h-0 flex-1 shrink! overflow-auto pb-28", !tiny && "sm:-ml-7 sm:w-[calc(100%+28px)]")}>
          <table className="w-full table-fixed border-separate border-spacing-0">
            <colgroup>
              <col style={{ width: 28 }} />
              {visibleCols.map(([k]) => <col key={k} style={W[k] ? { width: W[k] } : undefined} />)}
            </colgroup>
            <thead>
              <tr>
                <th className="sticky top-0 z-[2] w-[28px] bg-background px-0 pl-1 shadow-[inset_0_-1px_0_var(--et-hairline)]">
                  {selecting && <Box on={allChecked} label={t("editor.browse.selectAll")} onClick={() => setChecked(allChecked ? new Set() : new Set(items.map((r) => r.itemId)))} />}
                </th>
                {visibleCols.map(([k, labelKey, o, num]) => {
                  const on = order === o;
                  return (
                    <th key={k} aria-sort={on ? (reverse ? "descending" : "ascending") : undefined} className={cn("sticky top-0 z-[2] bg-background p-0 shadow-[inset_0_-1px_0_var(--et-hairline)]", num ? "text-right" : "text-left")}>
                      <button
                        type="button"
                        onClick={() => sortBy(o)}
                        className={cn(
                          "inline-flex min-h-8 w-full items-center gap-1 px-2.5 py-1 text-[12px] font-medium transition-colors hover:text-foreground",
                          k === "card" && "pl-0 pr-3",
                          k === lastCol && "pr-0",
                          num && "justify-end",
                          on ? "font-semibold text-foreground" : "text-muted-foreground",
                        )}
                        title={t(`editor.browse.sortBy.${k}`)}
                      >
                        <span className="min-w-0 break-words">{t(labelKey)}</span>{on && (reverse ? <ArrowUp className="size-3 shrink-0" strokeWidth={2.5} /> : <ArrowDown className="size-3 shrink-0" strokeWidth={2.5} />)}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody data-rows-fade>
              {topSpacerH > 0 && (
                <tr aria-hidden>
                  <td colSpan={totalColSpan} style={{ height: topSpacerH, padding: 0, border: 0 }} />
                </tr>
              )}
              {visibleItems.map((r) => (
                <TableRow
                  key={r.itemId}
                  r={r}
                  typeName={typeName.get(r.type) ?? r.type}
                  icon={iconOf(r.deck)}
                  words={words}
                  active={(selected ?? cursor) === r.itemId}
                  checked={checked.has(r.itemId)}
                  selecting={selecting}
                  dirty={dirtyId === r.itemId}
                  cols={cols}
                  lastCol={lastCol}
                  onOpen={() => { setCursor(r.itemId); setSelected(r.itemId); }}
                  onToggle={() => toggle(r.itemId)}
                />
              ))}
              {bottomSpacerH > 0 && (
                <tr aria-hidden>
                  <td colSpan={totalColSpan} style={{ height: bottomSpacerH, padding: 0, border: 0 }} />
                </tr>
              )}
            </tbody>
          </table>
          {more}
        </div>
      </section>
      {desktopDrawerOpen && (
        <div
          ref={resizeHandleRef}
          role="separator"
          aria-orientation="vertical"
          aria-label={t("editor.browse.resizeAria")}
          aria-valuenow={Math.round(approxDrawerW)}
          tabIndex={0}
          title={t("editor.browse.resizeTitle")}
          onPointerDown={startResize}
          onDoubleClick={() => setDrawerW(null)}
          onKeyDown={(e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); setDrawerW(approxDrawerW + (e.key === "ArrowLeft" ? 40 : -40)); } }}
          className="browse-resize absolute inset-y-0 z-30 w-3 cursor-col-resize touch-none outline-none"
          style={{ right: `calc(${drawerWExpr} - 6px)` }}
        />
      )}
      {drawerPresence.mounted && shownDrawerId && (
        <aside
          ref={drawerRef}
          {...drawerPresence.props}
          className="browse-drawer absolute inset-y-0 right-0 z-20 overflow-y-auto bg-background"
          style={{ width: drawerWExpr }}
          id="browse-inspector"
          aria-label={t("editor.browse.cardPanelAria")}
        >
          {renderEditor(shownDrawerId, !drawerPresence.closing)}
          {/* Room to scroll the last field clear of the corner Minimi / Ask bubble. */}
          <div aria-hidden className="h-24" />
        </aside>
      )}
      {dialogs}
    </div>
  );
}
