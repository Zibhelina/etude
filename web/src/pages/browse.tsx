// Browse: every card in an open, sortable table; the picked card opens beside it behind a single hairline.
// Phones show a list, then the card as its own page. An empty library is one page without the table.
import { Action, SearchField } from "@/components/ui/workspace";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useScreenRefresh } from "@/lib/screen-refresh";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, CalendarSync, ChevronLeft, ChevronRight, CirclePause, Flag, Minus, SearchX, FolderInput, MoreHorizontal, Pause, Play, Plus, RotateCcw, Tag, Trash2, Upload, X, Archive, ArchiveRestore } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { groupItems, ItemEditor, MoveDialog, NewItemDialog, ORDERS, TagDialog, useItemEditor } from "@/components/item-editor";
import { builtinTypeName } from "@/components/type-editor/starter";
import { useImportPicker } from "@/pages/decks";
import { api, type DeckNode, type ItemDetail, type SearchRow, type TypeSummary } from "@/lib/api";
import { useLocation, useReplaceRoute } from "@/lib/router";
import { usePhone } from "@/lib/phone";
import { useNarrow } from "@/lib/device";
import { haptic } from "@/lib/haptics";
import { PhoneCardInspector } from "@/components/phone-cards";
import { PhoneDecksTabs } from "@/components/phone-decks";
import { PhoneListSkeleton, PhoneLoadError, PhonePickSheet } from "@/components/phone-decks-sheets";
import { PhoneIconButton, PhoneTitle } from "@/components/phone-shell";
import { cn } from "@/lib/utils";
import { track } from "@/lib/telemetry";
import { useScreenLines } from "@/lib/screen";
import { fmtNumber, useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";
import "./collection-empty.css";
import "./phone-decks-rework.css";
import "./browse-ui.css";
import { DESCENDING, FILTERS, FLAG, PAGE, RAIL_LEAD, RAIL_TAIL, quote, searchWords } from "./browse/query";
import { BrowseRows, DESKTOP_ROW, PHONE_ROW, VIRTUALIZE_THRESHOLD } from "./browse/virtual-rows";
import { Blank, Box, Cover, DeckPath, DeskRow, RowBones, TableRow } from "./browse/rows";
import { Telemetry } from "./browse/memory-panel";
import { useDrawerWidth } from "./browse/use-drawer-width";
import { useBrowseSearch } from "./browse/use-browse-search";
import { useBulkActions } from "./browse/use-bulk-actions";
import { DesktopBrowseHeader } from "./browse/desktop-header";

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

export function BrowsePage({ initialQuery, openItem }: { initialQuery: string; openItem: string | null }) {
  const { t, locale } = useI18n();
  // Usage count (only when the person turned usage stats on).
  useEffect(() => track("browse.open"), []);
  const phone = usePhone();
  const tablet = useNarrow(1200);

  const [query, setQuery] = useState(initialQuery);
  const [chips, setChips] = useState<Set<string>>(new Set());
  const [deckF, setDeckF] = useState("");
  const [typeF, setTypeF] = useState("");
  const [tagF, setTagF] = useState("");
  const [picker, setPicker] = useState<null | "deck" | "tag" | "type" | "sort">(null);
  const [order, setOrder] = useState("relevance");
  const [reverse, setReverse] = useState(false);
  const [rows, setRows] = useState<SearchRow[]>([]);
  const [total, setTotal] = useState(0);
  const [resultQuery, setResultQuery] = useState<string | null>(null);
  const [onlyArchived, setOnlyArchived] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(openItem);
  const [cursor, setCursor] = useState<string | null>(openItem);
  const [dirtyId, setDirtyId] = useState<string | null>(null);
  const { editorRef, requestExit } = useItemEditor();
  const [selecting, setSelecting] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [decks, setDecks] = useState<DeckNode[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [types, setTypes] = useState<TypeSummary[]>([]);
  const [library, setLibrary] = useState<number | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [tagOpen, setTagOpen] = useState(false);
  const [confirm, setConfirm] = useState<null | "delete" | "reset" | "reschedule">(null);
  const [phoneNavDir, setPhoneNavDir] = useState<"push" | "pop" | null>(null);
  const [phoneEditing, setPhoneEditing] = useState(false);
  const [mode, setMode] = useState<"preview" | "edit">("preview");
  const [detail, setDetail] = useState<ItemDetail | null>(null);
  const copy = (english: string, nearest: string) => (locale === "en" ? english : nearest);
  const shownConfirm = useRetainedValue(confirm ? { kind: confirm, count: checked.size } : null);
  const desktopDrawerOpen = !phone && Boolean(selected);
  const drawerPresence = usePresence(desktopDrawerOpen, EXIT_MS.drawer);
  const shownDrawerId = useRetainedValue(desktopDrawerOpen ? selected : null, drawerPresence.mounted);
  const bulkOpen = (!phone || selecting) && checked.size > 0;
  const bulkPresence = usePresence(bulkOpen, EXIT_MS.bar);
  const shownBulkCount = useRetainedValue(bulkOpen ? checked.size : null, bulkPresence.mounted) ?? 0;
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const { resizeCleanup, rootRef, split, drawerRef, drawerW, minW, maxW, startResize, setDrawerW } = useDrawerWidth({ tablet });

  const { run, fullQuery, pending, setLoadingMore, loadMore, filtered, loadingMore } = useBrowseSearch({ phone, query, chips, deckF, typeF, tagF, order, reverse, rows, setRows, total, setTotal, setResultQuery, setOnlyArchived, setError, setCursor, setChecked, setLibrary });
  // A save or Undo can finish after the user has changed the search or sort.
  const refresh = useRef<() => void>(() => {});
  refresh.current = () => void run(fullQuery, Math.max(PAGE, rows.length));

  // Debounce typing, not opening Browse (including deep links) or switching sort/filter controls.
  const previousQuery = useRef(query);
  useEffect(() => {
    const typing = previousQuery.current !== query;
    previousQuery.current = query;
    pending.current = { target: PAGE, mode: "reset" };
    setLoadingMore(true);
    const t = setTimeout(() => {
      if (listRef.current) listRef.current.scrollTop = 0;
      void run(fullQuery);
    }, typing ? 180 : 0);
    return () => {
      clearTimeout(t);
      pending.current = null;
    };
  }, [query, fullQuery, order, reverse, run]);

  const { path: locPath, params: locParams } = useLocation();
  const replaceRoute = useReplaceRoute();
  const locUrlRef = useRef("");
  locUrlRef.current = locPath + (locParams.toString() ? `?${locParams}` : "");

  const route = useRef({ initialQuery, openItem });
  useEffect(() => {
    if (route.current.initialQuery !== initialQuery || route.current.openItem !== openItem) {
      route.current = { initialQuery, openItem };
      // A link or history navigation can reuse this screen. Our own URL writes already match.
      if (query !== initialQuery || selected !== openItem) {
        setQuery(initialQuery);
        setSelected(openItem);
        setCursor(openItem);
        setChips(new Set());
        setDeckF("");
        setTypeF("");
        setTagF("");
        setChecked(new Set());
        setSelecting(false);
      }
      return;
    }
    const p = new URLSearchParams();
    if (query) p.set("q", query);
    if (selected) p.set("item", selected);
    const url = `/browse${p.toString() ? `?${p}` : ""}`;
    if (locUrlRef.current !== url) replaceRoute(url);
  }, [initialQuery, openItem, query, selected, replaceRoute]);

  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let live = true;
    api.decks().then((d) => { if (live) setDecks(d); }).catch(() => {});
    api.tags().then((t) => { if (live) setTags(t.map((x) => x.tag)); }).catch(() => {});
    api.types().then((types) => { if (live) setTypes(types); }).catch(() => {});
    return () => { live = false; };
  }, [revision]);
  // The inspector's figures and flag. The editor loads its own copy, which drafts are merged into.
  useEffect(() => {
    if (phone || !shownDrawerId) return;
    let live = true;
    void (async () => {
      try {
        const item = await api.item(shownDrawerId);
        if (live) setDetail(item);
      } catch { /* The editor reports a card that can't be loaded. */ }
    })();
    return () => { live = false; };
  }, [phone, shownDrawerId, revision]);
  // An unfiltered page already carries the library total. Refresh a filtered count after edits,
  // even if the previous count was still in flight.
  const needsCount = !!fullQuery.trim() && library == null;
  useEffect(() => {
    if (!needsCount) return;
    let live = true;
    api.search("", { limit: 0 }).then(
      (r) => { if (live) setLibrary(r.total); },
      () => { if (live) setLibrary(null); },
    );
    return () => { live = false; };
  }, [needsCount, revision]);
  const changed = () => { setLibrary(null); setRevision((r) => r + 1); refresh.current(); };
  useScreenRefresh(changed);
  const importFile = useImportPicker(changed);

  const items = useMemo(() => groupItems(rows), [rows]);
  const words = useMemo(() => searchWords(query), [query]);
  const typeName = useMemo(() => new Map(types.map((item) => [item.id, builtinTypeName(item, t)])), [types, locale, t]);
  const deckNames = useMemo(() => decks.map((d) => d.name), [decks]);
  const deckIconMap = useMemo(() => new Map(decks.map((d) => [d.name, d.icon])), [decks]);

  // Every pane keeps the same row pitch when the inspector opens, including during drag.
  const rowHeight = phone ? PHONE_ROW : DESKTOP_ROW;
  const virtualize = items.length > VIRTUALIZE_THRESHOLD;

  // The row the arrow keys are on. The drawer opens with Enter or a click and then follows it.

  useScreenLines("browse", [`Browse${query ? ` searching "${query}"` : ""}${selected ? `, item ${selected} open in the editor` : ""}`]);

  const open = useCallback((id: string) => {
    if (id !== selected) requestExit(() => { setCursor(id); setSelected(id); setPhoneEditing(false); });
  }, [selected, requestExit]);
  const toggle = useCallback((id: string) => {
    setSelecting(true);
    setChecked((c) => {
      const n = new Set(c);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  }, []);
  const endSelect = () => { setSelecting(false); setChecked(new Set()); };
  const allChecked = items.length > 0 && checked.size === items.length && items.every((r) => checked.has(r.itemId));

  const step = (k: number) => {
    if (!items.length) return;
    let i = items.findIndex((r) => r.itemId === (selected ?? cursor));
    i = i < 0 ? 0 : Math.max(0, Math.min(items.length - 1, i + k));
    // Stepping towards the end of what's loaded brings in the next page.
    if (!phone && k > 0 && i >= items.length - 5) void loadMore();
    const id = items[i].itemId;
    if (id === selected) return;
    requestExit(() => selectRow(id, i));
  };
  const selectRow = (id: string, i: number) => {
    const focus = document.activeElement;
    if (focus instanceof HTMLElement && focus.closest(".browse-page") && !focus.closest("#browse-inspector")) focus.blur();
    setCursor(id);
    if (selected) setSelected(id);
    requestAnimationFrame(() => {
      const scroller = listRef.current;
      if (!scroller) return;
      const el = scroller.querySelector(`[data-id="${CSS.escape(id)}"]`);
      if (el) {
        el.scrollIntoView({ block: "nearest" });
      } else if (virtualize) {
        const headerH = scroller.querySelector("thead")?.offsetHeight ?? 0;
        const rowTop = i * rowHeight;
        const rowBottom = rowTop + rowHeight;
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
      if (resizeCleanup.current) return;
      if (rootRef.current?.closest("[inert]")) return;
      if (rootRef.current?.closest(".notes-split.is-multi .note-pane:not(.is-focus)")) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest("[data-agent-panel], [data-minimi-chat], .excalidraw")) return;
      const typing = !!t?.closest("input, textarea, select, [contenteditable=true], .cm-editor");
      const overlay = !!document.querySelector(':is([role=dialog], [role=menu], [role=alertdialog], [role=listbox]):not([data-state=closed])');
      if (!overlay && (!typing || t === searchRef.current) && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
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
        if (phone ? selecting : checked.size) {
          e.preventDefault();
          endSelect();
          return;
        }
        if (selected) {
          e.preventDefault();
          requestExit(() => setSelected(null));
          return;
        }
        return;
      }
      if (typing || overlay || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "/") { e.preventDefault(); searchRef.current?.focus(); return; }

      if (e.key === "ArrowDown" || e.key === "j") { e.preventDefault(); step(1); return; }
      if (e.key === "ArrowUp" || e.key === "k") { e.preventDefault(); step(-1); return; }
      if (e.key === "Enter" && !selected && cursor && !(t && t.closest("button, a"))) { e.preventDefault(); setSelected(cursor); return; }
      const current = selected ?? cursor;
      if (e.key === "x" && current && items.some((r) => r.itemId === current)) { toggle(current); return; }
      if (e.key === "n") { e.preventDefault(); setCreating(true); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [items, selected, cursor, selecting, checked, phone]);

  const { bulkSuspend, bulkArchive, bulkMove, bulkTag, bulkDelete, bulkReschedule, bulkReset, setFlag, pickedRows, setSuspended } = useBulkActions({ t, rows, selected, setSelected, editorRef, checked, changed, items, endSelect });

  // Only the current unfiltered response can prove the collection is empty. A previous
  // zero is not evidence while a different search is debouncing or after a failed request.
  const loaded = resultQuery === fullQuery;
  const zero = loaded && !error && total === 0;
  const empty = zero && !fullQuery.trim() && !onlyArchived;
  const showTools = !empty && (resultQuery !== null || !!fullQuery || !!error);
  const clear = () => {
    setQuery(""); setChips(new Set()); setDeckF(""); setTypeF(""); setTagF("");
    if (!phone) searchRef.current?.focus();
  };
  const sortBy = (o: string) => {
    if (order === o) setReverse((v) => !v);
    else { setOrder(o); setReverse(false); }
  };
  const descending = DESCENDING.has(order) !== reverse;
  const Direction = descending ? ArrowDown : ArrowUp;
  const orders = [
    ...ORDERS.map(([value]) => ({ value, label: t(`editor.order.${value}`) })),
    ...COLS.filter(([, , value]) => !ORDERS.some(([v]) => v === value)).map(([, key, value]) => ({ value, label: t(key) })),
  ];
  const orderLabel = orders.find((o) => o.value === order)?.label;
  const syntax = /(^|\s|\()-?[a-z]+:/i.test(query);
  const [searchFocused, setSearchFocused] = useState(false);
  const search = (
    <SearchField size="roomy" containerClassName="browse-search" ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)}
      onFocus={() => setSearchFocused(true)} onBlur={() => setSearchFocused(false)}
      placeholder={t(searchFocused ? "editor.browse.searchPlaceholder" : "editor.browse.searchAria")} title={t("editor.browse.searchPlaceholder")}
      aria-label={t("editor.browse.searchAria")} autoComplete="off" spellCheck={false} className={cn(syntax && "font-mono")}
      aria-keyshortcuts="Meta+K Control+K"
      clear={query ? { label: t("editor.common.clearSearch"), run: () => setQuery("") } : undefined} />
  );
  const toggleChip = (key: string) => setChips((current) => {
    const next = new Set(current);
    next.has(key) ? next.delete(key) : next.add(key);
    return next;
  });
  const railChip = ([key, label]: (typeof FILTERS)[number]) => (
    <button key={key} type="button" className="pdr-chip" aria-pressed={chips.has(key)} onClick={() => { haptic("selection"); toggleChip(key); }}>{t(label)}</button>
  );
  const railPick = (kind: "deck" | "tag" | "type", value: string, label: string) => (
    <button type="button" className="pdr-chip" aria-haspopup="dialog" aria-pressed={!!value} onClick={() => { haptic("light"); setPicker(kind); }}>
      <span className="truncate">{value ? label : t(kind === "tag" ? "editor.common.tag" : `editor.common.${kind}`)}</span><ChevronDown size={13} aria-hidden />
    </button>
  );
  const phoneFilters = (
    <div className="pdr-browse-tools">
      {search}
      <div className="pdr-rail" role="group" aria-label={t("notes.database.filter")}>
        {RAIL_LEAD.map(railChip)}
        {railPick("deck", deckF, deckF.split("::").pop() ?? "")}
        {tags.length > 0 && railPick("tag", tagF, `#${tagF}`)}
        {railPick("type", typeF, typeName.get(typeF) ?? typeF)}
        <button type="button" className="pdr-chip" aria-haspopup="dialog" aria-label={`${t("editor.browse.sortBy")} · ${orderLabel}`} aria-pressed={order !== "relevance" || reverse} onClick={() => { haptic("light"); setPicker("sort"); }}>
          <span className="truncate">{order === "relevance" && !reverse ? t("editor.browse.sortBy") : orderLabel}</span>
          {order === "relevance" && !reverse ? <ArrowUpDown size={13} aria-hidden /> : <Direction size={13} aria-hidden />}
        </button>
        {RAIL_TAIL.map(railChip)}
        {filtered && <button type="button" className="pdr-chip is-plain" onClick={() => { haptic("light"); clear(); }}>{t("editor.browse.clearFilters")}</button>}
      </div>
    </div>
  );
  const anyDeck = { value: "", label: t("editor.browse.allDecks") };
  const pickers = phone && (
    <>
      <PhonePickSheet open={picker === "deck"} onClose={() => setPicker(null)} title={t("editor.common.deck")} value={deckF} onPick={setDeckF} searchLabel={t("home.header.search")}
        options={[anyDeck, ...decks.filter((d) => !d.archived).map((d) => ({ value: d.name, label: d.name.split("::").pop() ?? d.name, depth: d.depth }))]} />
      <PhonePickSheet open={picker === "tag"} onClose={() => setPicker(null)} title={t("editor.common.tag")} value={tagF} onPick={setTagF} searchLabel={t("home.header.search")}
        options={[{ value: "", label: t("editor.browse.anyTag") }, ...tags.map((tag) => ({ value: tag, label: tag }))]} />
      <PhonePickSheet open={picker === "type"} onClose={() => setPicker(null)} title={t("editor.common.type")} value={typeF} onPick={setTypeF} searchLabel={t("editor.types.searchPlaceholder")}
        options={[{ value: "", label: t("editor.browse.anyType") }, ...types.map((item) => ({ value: item.id, label: builtinTypeName(item, t) }))]} />
      <PhonePickSheet open={picker === "sort"} onClose={() => setPicker(null)} title={t("editor.browse.sortBy")} value={order} onPick={sortBy}
        options={orders.map(({ value, label }) => ({ value, label: label ?? value }))} />
    </>
  );

  const header = (
    <>
      <PhoneTitle
        title={t("editor.browse.title")}
        className="lib-phone-title px-0 pb-2"
        actions={showTools ? (
          <>
            {(items.length > 0 || selecting) && (
              <button
                type="button"
                className="min-h-[44px] px-2 text-[14.5px] font-medium text-muted-foreground active:text-foreground"
                aria-label={selecting ? t("editor.common.done") : t("editor.common.select")}
                data-active={selecting || undefined}
                onClick={() => {
                  haptic("selection");
                  if (selecting) endSelect();
                  else setSelecting(true);
                }}
              >
                {selecting ? t("editor.common.done") : t("editor.common.select")}
              </button>
            )}
            <PhoneIconButton label={t("editor.browse.newCard")} onClick={() => setCreating(true)}>
              <Plus strokeWidth={1.9} />
            </PhoneIconButton>
          </>
        ) : undefined}
      />
      {loaded && !empty && !error && (
        <span data-browse-count aria-live="polite" className="sr-only">
          {library != null && total !== library ? t("editor.browse.countOfTotal", { count: fmtNumber(total), total: fmtNumber(library) }) : t("editor.common.cardCount", { count: total, n: fmtNumber(total) })}
        </span>
      )}
    </>
  );

  const bulkBar = bulkPresence.mounted && (
    <div {...bulkPresence.props} className="browse-fi browse-bulk">
      <b>{t("editor.bulk.selectedCount", { n: fmtNumber(shownBulkCount) })}</b>
      <Action variant="ghost" onClick={() => setMoveOpen(true)} aria-label={t("editor.common.move")}><FolderInput size={16} /><span>{t("editor.common.move")}</span></Action>
      <Action variant="ghost" onClick={() => setTagOpen(true)} aria-label={t("editor.common.tags")}><Tag size={16} /><span>{t("editor.common.tags")}</span></Action>
      <Action variant="ghost" className="browse-bulk-wide" onClick={() => bulkSuspend(true)}><Pause size={16} />{t("editor.common.suspend")}</Action>
      <Action variant="ghost" className="browse-bulk-wide" onClick={() => setConfirm("reset")}><RotateCcw size={16} />{t("editor.common.startOver")}</Action>
      <Action variant="ghost" className="browse-bulk-wide" onClick={() => setConfirm("delete")}><Trash2 size={16} />{t("editor.common.delete")}</Action>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Action variant="ghost" icon aria-label={t("editor.common.moreActions")}><MoreHorizontal size={18} /></Action></DropdownMenuTrigger>
        <DropdownMenuContent className="browse-menu" align="end">
          <DropdownMenuItem onSelect={() => bulkSuspend(true)}><Pause />{t("editor.common.suspend")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => bulkSuspend(false)}><Play />{t("editor.common.unsuspend")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => bulkArchive(true)}><Archive />{t("editor.common.archive")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => bulkArchive(false)}><ArchiveRestore />{t("editor.common.unarchive")}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setConfirm("reset")}><RotateCcw />{t("editor.common.startOver")}</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirm("delete")}><Trash2 />{t("editor.common.delete")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Action variant="ghost" icon onClick={endSelect} title={t("editor.browse.doneTitle")} aria-label={t("editor.bulk.clearSelection")}><X size={17} /></Action>
    </div>
  );

  const noMatch = onlyArchived ? (
    <div className="browse-blank">
      <h2>{t("editor.browse.onlyArchived")}</h2>
      <div className="collection-empty-actions">
        <Action variant="outline" onClick={() => setQuery("is:archived")}>{t("editor.browse.showArchived")}</Action>
      </div>
    </div>
  ) : (
    <div className="browse-blank">
      <SearchX size={32} strokeWidth={1.4} aria-hidden />
      <h2>{t("editor.browse.noMatchTitle")}</h2>
      <span>{query.trim() ? (filtered ? t("editor.browse.noMatchQueryAndFilters", { query }) : t("editor.browse.noMatchQuery", { query })) : t("editor.browse.noMatchFilters")}</span>
      <div className="collection-empty-actions">
        <Action variant="outline" onClick={clear}>{t(filtered ? (query.trim() ? "editor.browse.clearSearchAndFilters" : "editor.browse.clearFilters") : "editor.common.clearSearch")}</Action>
      </div>
    </div>
  );
  const more = total > rows.length && (
    <div className="flex justify-center py-4">
      <Action variant="outline" disabled={loadingMore} onClick={() => void loadMore()}>{t("editor.browse.showMore", { n: fmtNumber(Math.min(PAGE, total - rows.length)) })}</Action>
    </div>
  );
  const dialogs = (
    <>
      <MoveDialog open={moveOpen} onOpenChange={setMoveOpen} decks={deckNames} onMove={bulkMove} />
      <TagDialog open={tagOpen} onOpenChange={setTagOpen} tags={tags} onApply={bulkTag} />
      <AlertDialog open={Boolean(confirm)} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {shownConfirm?.kind === "reschedule" ? t("decks.options.rescheduleTitle") : shownConfirm?.kind === "delete"
                ? t("editor.browse.deleteCardsTitle", { count: shownConfirm.count, n: fmtNumber(shownConfirm.count) })
                : t("editor.browse.resetCardsTitle", { count: shownConfirm?.count ?? 0, n: fmtNumber(shownConfirm?.count ?? 0) })}
            </AlertDialogTitle>
            <AlertDialogDescription>{shownConfirm?.kind === "reschedule" ? t("decks.options.rescheduleBody") : shownConfirm?.kind === "delete" ? t("editor.bulk.deleteDesc") : t("editor.browse.resetCardsDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("editor.common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant={shownConfirm?.kind === "delete" ? "destructive" : "default"} onClick={() => confirm && (confirm === "delete" ? bulkDelete() : confirm === "reschedule" ? bulkReschedule() : bulkReset())}>
              {shownConfirm?.kind === "delete" ? t("editor.common.delete") : shownConfirm?.kind === "reschedule" ? t("decks.options.reschedule") : t("editor.common.startOver")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  // Fills the pane on desktop (under the tab bar) and the window on phones (cancelling main's bottom padding).
  const H = phone ? "h-[calc(100dvh-var(--tabbar-h))] -mb-6" : "h-full";
  const renderEditor = (id: string, interactive: boolean) => (
    <ItemEditor
      key={id}
      ref={interactive ? editorRef : undefined}
      id={id}
      gutter={!phone}
      closeX={!phone}
      onBack={() => interactive && requestExit(() => {
        if (phone && phoneEditing) {
          setPhoneEditing(false);
        } else {
          setPhoneNavDir("pop");
          setSelected(null);
        }
      })}
      decks={deckNames}
      deckNodes={decks}
      tags={tags}
      onDirtyChange={(d) => interactive && setDirtyId(d ? id : null)}
      onSaved={(stillDirty) => {
        if (!interactive) return;
        changed();
        if (phone && phoneEditing && !stillDirty) setPhoneEditing(false);
      }}
      onDeleted={() => {
        if (!interactive) return;
        setPhoneNavDir("pop");
        setPhoneEditing(false);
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

  const visibleCols = COLS.filter(([key, , sort]) => {
    if (key === "deck" || key === "type") return false;
    return key !== "every" && key !== "missed" || order === sort;
  });
  const iconOf = (deck: string) => deckIconMap.get(deck.split("::")[0]) ?? null;

  // Manage → Browse supplies an exact deck search rather than the filter chip.
  const scope = /^deck:(?:"([^"]+)"|([^\s()"]+))$/i.exec(query.trim());
  const defaultDeck = deckF || (scope && deckNames.find((name) => name === (scope[1] ?? scope[2]))) || undefined;
  const deckMap = useMemo(() => new Map(decks.map((d) => [d.name, d])), [decks]);
  const fullInspector = phone ? !!selected : !split && drawerPresence.mounted;
  const flagLabels = useMemo(() => [locale === "en" ? "Flag" : FLAG, locale === "en" ? "Remove flag" : `${t("editor.common.remove")} · ${FLAG}`] as const, [locale, t]);
  const flagRow = useRef(setFlag);
  flagRow.current = setFlag;
  const onFlag = useCallback((id: string, on: boolean) => void flagRow.current(id, on), []);
  if (!phone) {
    const chip = (key: string, label: string, term: string) => (
      <button key={key} type="button" className="bu-chip" aria-pressed={chips.has(key)} title={term} onClick={() => toggleChip(key)}>{label}</button>
    );
    const cols = COLS.filter(([key, , sort]) => key !== "deck" && (key !== "missed" && key !== "edited" || order === sort));
    const colLabel = (key: string, label: string) => key === "next" ? copy("Next due", t(label)) : key === "every" ? copy("Interval", t(label)) : t(label);
    const picked = items.filter((r) => checked.has(r.itemId));
    const allFlagged = picked.length > 0 && picked.every((r) => r.tags.includes(FLAG)), allSuspended = pickedRows.length > 0 && pickedRows.every((r) => r.suspended);
    const row = items.find((r) => r.itemId === shownDrawerId), shown = detail?.id === shownDrawerId ? detail : null;
    const at = items.findIndex((r) => r.itemId === shownDrawerId);
    const deck = shown?.deck ?? row?.deck, itemTags = shown?.tags ?? row?.tags ?? [];
    const flagged = itemTags.includes(FLAG), suspended = shown ? shown.cards.length > 0 && shown.cards.every((c) => c.suspended) : false;
    return (
      <div ref={rootRef} className="browse-root browse-page bu-page" data-selecting style={{ "--row-h": `${rowHeight}px` } as React.CSSProperties}>
        <DesktopBrowseHeader
          t={t}
          chips={chips}
          deckF={deckF}
          setDeckF={setDeckF}
          typeF={typeF}
          setTypeF={setTypeF}
          order={order}
          total={total}
          error={error}
          setCreating={setCreating}
          decks={decks}
          types={types}
          copy={copy}
          filtered={filtered}
          typeName={typeName}
          loaded={loaded}
          showTools={showTools}
          clear={clear}
          sortBy={sortBy}
          Direction={Direction}
          orders={orders}
          search={search}
          toggleChip={toggleChip}
          fullInspector={fullInspector}
          chip={chip}
        />
        <div className="bu-split" data-split={split && drawerPresence.mounted || undefined}>
          <section className="bu-list" inert={fullInspector}>
            <div className="deck-entry-browse-receipt">
              <NewItemDialog open={creating} onOpenChange={setCreating} decks={deckNames} types={types} defaultDeck={defaultDeck} onCreated={changed} />
            </div>
            {error && <p role="alert" className="bu-error">{error}</p>}
            <div ref={listRef} className="browse-tw">
              {empty ? (
                <div className="browse-blank">
                  <Blank />
                  <h2>{t("editor.browse.emptyTitle")}</h2>
                  <span>{t("editor.browse.emptyDesc")}</span>
                  <div className="bu-actions">
                    <button type="button" className="bu-btn is-primary" onClick={() => setCreating(true)}><Plus size={15} aria-hidden />{t("editor.browse.newCard")}</button>
                    <button type="button" className="bu-btn" onClick={importFile}><Upload size={15} aria-hidden />{t("editor.common.import")}</button>
                  </div>
                </div>
              ) : zero ? noMatch : !items.length ? !error && <RowBones /> : (
                <table>
                  <thead>
                    <tr>
                      <th className="browse-box-col">
                        <button type="button" className="browse-check" role="checkbox" aria-checked={allChecked ? true : checked.size ? "mixed" : false} aria-label={t("editor.browse.selectAll")}
                          onClick={() => setChecked(allChecked ? new Set() : new Set(items.map((r) => r.itemId)))}>
                          <span>{allChecked ? <Check size={11} strokeWidth={3} /> : checked.size > 0 && <Minus size={11} strokeWidth={3} />}</span>
                        </button>
                      </th>
                      {cols.map(([key, label, sort]) => (
                        <th key={key} className={key === "card" ? undefined : `bu-${key === "next" ? "due" : key === "missed" || key === "edited" ? "extra" : key}-col`} aria-sort={order === sort ? (descending ? "descending" : "ascending") : undefined}>
                          <button type="button" onClick={() => sortBy(sort)} title={t(`editor.browse.sortBy.${key}`)}>{colLabel(key, label)}{order === sort && <Direction size={11} aria-hidden />}</button>
                        </th>
                      )).sort((a, b) => Number(a.key === "recall") - Number(b.key === "recall"))}
                      <th className="bu-flag-col" aria-label={flagLabels[0]} />
                    </tr>
                  </thead>
                  <tbody data-rows-fade>
                    <BrowseRows scroller={listRef} items={items} rowHeight={rowHeight}>{(r) => (
                      <DeskRow key={r.itemId} r={r} typeName={typeName.get(r.type) ?? r.type} decks={deckMap} words={words} active={(selected ?? cursor) === r.itemId}
                        checked={checked.has(r.itemId)} dirty={dirtyId === r.itemId && selected === r.itemId} order={order} flagLabels={flagLabels} onOpen={open} onToggle={toggle} onFlag={onFlag} />
                    )}</BrowseRows>
                  </tbody>
                </table>
              )}
              {more}
            </div>
          </section>
          {drawerPresence.mounted && shownDrawerId && (
            <aside ref={drawerRef} {...drawerPresence.props} className={cn("browse-drawer", !split && "browse-full")} style={{ width: split ? drawerW : "100%" }} aria-label={t("editor.browse.cardPanelAria")}>
              {split && desktopDrawerOpen && (
                <div role="separator" aria-orientation="vertical" aria-label={t("editor.browse.resizeAria")}
                  aria-valuemin={minW} aria-valuemax={maxW} aria-valuenow={drawerW} tabIndex={0}
                  title={t("editor.browse.resizeTitle")} onPointerDown={startResize} onDoubleClick={() => setDrawerW(null)}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                      e.preventDefault();
                      setDrawerW(drawerW + (e.key === "ArrowLeft" ? 40 : -40));
                    }
                  }} className="browse-resize" />
              )}
              {/* The editor's own blocks and these are laid out as one column; browse-ui.css sets the order. */}
              <div id="browse-inspector" key={shownDrawerId} data-ready={deck != null || undefined} data-mode={mode}>
                {deck != null && (
                  <>
                    <div className="bu-crumb">
                      <Cover deck={deck} decks={deckMap} size={24} /><DeckPath deck={deck} />
                      <button type="button" className="bu-orb" onClick={() => requestExit(() => setSelected(null))} aria-label={t("editor.common.close")} title={t("editor.item.closeTitle")}><X size={15} aria-hidden /></button>
                    </div>
                    <div className="bu-bar">
                      <div className="bu-seg" role="group" aria-label={t("editor.browse.cardPanelAria")}>
                        <button type="button" aria-pressed={mode === "preview"} onClick={() => setMode("preview")}>{t("editor.typeEditor.preview")}</button>
                        <button type="button" aria-pressed={mode === "edit"} onClick={() => setMode("edit")}>{t("editor.common.edit")}</button>
                      </div>
                      {at >= 0 && (
                        <div className="bu-pager">
                          <button type="button" className="bu-orb" disabled={at === 0} onClick={() => step(-1)} aria-label={t("study.action.previousCard")}><ChevronLeft size={16} aria-hidden /></button>
                          <span>{fmtNumber(at + 1)} / {fmtNumber(rows.length < total ? total : items.length)}</span>
                          <button type="button" className="bu-orb" disabled={at === items.length - 1} onClick={() => step(1)} aria-label={t("study.watch.nextCard")}><ChevronRight size={16} aria-hidden /></button>
                        </div>
                      )}
                    </div>
                    {shown ? <Telemetry item={shown} /> : <div className="bu-memory is-loading" aria-hidden><span className="et-shimmer" /><span className="et-shimmer" /></div>}
                    <div className="bu-kind">
                      <span>{typeName.get(shown?.type ?? row?.type ?? "") ?? shown?.type ?? row?.type}</span>
                      {itemTags.filter((tag) => tag !== FLAG).map((tag) => <button key={tag} type="button" className="bu-tag" onClick={() => requestExit(() => setQuery(`tag:${quote(tag)}`))}>#{tag}</button>)}
                    </div>
                    <div className="bu-foot">
                      <button type="button" className="bu-btn" aria-pressed={flagged} data-flagged={flagged || undefined} onClick={() => void setFlag(shownDrawerId, !flagged)}><Flag size={14} aria-hidden />{copy(flagged ? "Flagged" : "Flag", FLAG)}</button>
                      <button type="button" className="bu-btn" disabled={!shown} onClick={() => shown && void setSuspended(shown, !suspended)}>{suspended ? <Play size={12} aria-hidden /> : <CirclePause size={15} aria-hidden />}{t(suspended ? "editor.common.unsuspend" : "editor.common.suspend")}</button>
                    </div>
                  </>
                )}
                {renderEditor(shownDrawerId, !drawerPresence.closing)}
              </div>
            </aside>
          )}
        </div>
        {bulkPresence.mounted && (
          <div {...bulkPresence.props} className="browse-fi bu-bulk" role="toolbar" aria-label={t("editor.common.moreActions")}>
            <b>{t("editor.bulk.selectedCount", { n: fmtNumber(shownBulkCount) })}</b>
            <button type="button" onClick={() => setMoveOpen(true)}>{t("editor.common.move")}</button>
            <button type="button" onClick={() => setTagOpen(true)}>{t("editor.common.tags")}</button>
            <button type="button" onClick={() => void (allFlagged ? bulkTag([], [FLAG]) : bulkTag([FLAG], []))}>{flagLabels[allFlagged ? 1 : 0]}</button>
            <button type="button" onClick={() => void bulkSuspend(!allSuspended)}>{t(allSuspended ? "editor.common.unsuspend" : "editor.common.suspend")}</button>
            <button type="button" onClick={() => setConfirm("reschedule")}>{t("decks.options.reschedule")}</button>
            <button type="button" className="is-danger" onClick={() => setConfirm("delete")}>{t("editor.common.delete")}</button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><button type="button" className="is-icon" aria-label={t("editor.common.moreActions")}><MoreHorizontal size={17} aria-hidden /></button></DropdownMenuTrigger>
              <DropdownMenuContent className="browse-menu" align="end">
                <DropdownMenuItem onSelect={() => bulkSuspend(true)}><Pause />{t("editor.common.suspend")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => bulkSuspend(false)}><Play />{t("editor.common.unsuspend")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setConfirm("reschedule")}><CalendarSync />{t("decks.options.reschedule")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => bulkArchive(true)}><Archive />{t("editor.common.archive")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => bulkArchive(false)}><ArchiveRestore />{t("editor.common.unarchive")}</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setConfirm("reset")}><RotateCcw />{t("editor.common.startOver")}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <button type="button" className="is-icon" onClick={endSelect} title={t("editor.browse.doneTitle")} aria-label={t("editor.bulk.clearSelection")}><X size={16} aria-hidden /></button>
          </div>
        )}
        {dialogs}
      </div>
    );
  }
  return (
    <div ref={rootRef} className={cn(H, "browse-root relative flex min-w-0 overflow-hidden")}>
      <section className={cn("ui-page browse-page", phone && phoneNavDir === "pop" && "m-nav-pop")} inert={fullInspector} data-selecting={selecting || undefined} style={{ "--row-h": `${rowHeight}px` } as React.CSSProperties}>
        {header}
        <PhoneDecksTabs active="browse" />
        <div className="deck-entry-browse-receipt">
          <NewItemDialog open={creating} onOpenChange={setCreating} decks={deckNames} types={types} defaultDeck={defaultDeck} onCreated={changed} />
        </div>
        {(showTools || resultQuery === null) && phoneFilters}
        {error && !(phone && !items.length) && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div ref={listRef} className="browse-tw">
          {phone && error && !items.length ? (
            <PhoneLoadError title={t("editor.browse.loadErrorTitle")} message={error} onRetry={() => { setError(null); void run(fullQuery); }}>
              {(filtered || query) && <button type="button" className="pdr-btn" onClick={clear}>{t("editor.browse.clearFilters")}</button>}
            </PhoneLoadError>
          ) : phone && resultQuery === null ? (
            <PhoneListSkeleton rows={7} label={t("decks.common.loading")} />
          ) : empty ? (
            <div className="browse-blank">
              <Blank />
              <h2>{t("editor.browse.emptyTitle")}</h2>
              <span>{t("editor.browse.emptyDesc")}</span>
              <div className="collection-empty-actions">
                <Action onClick={() => setCreating(true)}><Plus aria-hidden />{t("editor.browse.newCard")}</Action>
                <Action variant="outline" onClick={importFile}><Upload aria-hidden />{t("editor.common.import")}</Action>
              </div>
            </div>
          ) : zero ? noMatch : !items.length ? null : (
            <table className="w-full table-fixed border-separate border-spacing-0">
              <thead>
                <tr>
                  <th className="browse-box-col">
                    {selecting && <Box on={allChecked} label={t("editor.browse.selectAll")} onClick={() => setChecked(allChecked ? new Set() : new Set(items.map((r) => r.itemId)))} />}
                  </th>
                  {visibleCols.map(([k, label, sort, num]) => (
                    <th key={k} className={cn(`browse-${k === "every" || k === "missed" ? "extra" : k}-col`, num && "text-right")} aria-sort={order === sort ? (descending ? "descending" : "ascending") : undefined}>
                      <button type="button" onClick={() => sortBy(sort)} title={t(`editor.browse.sortBy.${k}`)}>
                        <span className="truncate">{t(label)}</span>{order === sort && <Direction size={13} />}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody data-rows-fade>
                <BrowseRows scroller={listRef} items={items} rowHeight={rowHeight}>{(r) => (
                  <TableRow key={r.itemId} r={r} typeName={typeName.get(r.type) ?? r.type} icon={iconOf(r.deck)}
                    words={words} active={(selected ?? cursor) === r.itemId} checked={checked.has(r.itemId)} selecting={selecting}
                    dirty={dirtyId === r.itemId && selected === r.itemId} order={order} phone={phone} onOpen={open} onToggle={toggle} />
                )}</BrowseRows>
              </tbody>
            </table>
          )}
          {more}
        </div>
        {bulkBar}
      </section>
      {phone && selected && (
        phoneEditing ? (
          <section className="browse-full m-nav-push" id="browse-inspector">{renderEditor(selected, true)}</section>
        ) : (
          <PhoneCardInspector
            id={selected}
            backLabel={t("editor.browse.title")}
            items={items}
            decks={decks}
            revision={revision}
            onClose={() => {
              setPhoneNavDir("pop");
              setPhoneEditing(false);
              setSelected(null);
            }}
            onEdit={() => setPhoneEditing(true)}
            onStep={(nextId) => {
              setCursor(nextId);
              setSelected(nextId);
            }}
            onChanged={changed}
          />
        )
      )}
      {pickers}
      {dialogs}
    </div>
  );
}
