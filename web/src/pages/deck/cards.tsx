import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useScreenRefresh } from "@/lib/screen-refresh";
import { ChevronDown, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Action, SearchField } from "@/components/ui/workspace";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { BulkBar, CheckBox, groupItems, ItemEditor, ItemRow, ORDERS, OrderSelect, SearchHints, useItemEditor, type ItemRowData } from "@/components/item-editor";
import { api, type DeckNode, type SearchRow } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useLocation, useReplaceRoute } from "@/lib/router";
import { EmptyState, Section } from "@/components/page";
import { leafOf } from "@/components/move-deck";
import { usePhone } from "@/lib/phone";
import { PhoneCardInspector, PhoneCardRow } from "@/components/phone-cards";
import { PhoneListSkeleton, PhoneLoadError, PhonePickSheet } from "@/components/phone-decks-sheets";
import { builtinTypeName } from "@/components/type-editor/starter";
import { haptic } from "@/lib/haptics";
import { useRetainedValue } from "@/lib/motion-presence";
import { deckTerm } from "./status";

const CARDS_PAGE = 200;
/** The deck's quick filters on a phone; each adds one term of the search language. */
const DECK_CHIPS = [
  ["editor.filter.due", "is:due"],
  ["editor.filter.new", "is:new"],
  ["editor.filter.flagged", "tag:flagged"],
  ["editor.filter.suspended", "is:suspended"],
  ["editor.filter.oftenMissed", "prop:lapses>=2"],
  ["editor.filter.missedToday", "rated:1:1"],
] as const;

/** Every card in the deck and its subdecks, with the same rows, filters and editor as Browse. */
const CardRow = memo(function CardRow({ row, active, checked, hideDeck, onOpen, onToggle }: { row: ItemRowData; active: boolean; checked: boolean; hideDeck: boolean; onOpen(id: string): void; onToggle(id: string): void }) {
  return (
    <ItemRow row={row} active={active} checked={checked} hideDeck={hideDeck} className="min-h-14 py-3 last:border-b-0 sm:px-4"
      onOpen={() => onOpen(row.itemId)} onToggle={() => onToggle(row.itemId)} />
  );
});

export function DeckCards({ deck, deckNodes, hasChildren, active, created, onAdd, onChanged }: { deck: string; deckNodes?: DeckNode[]; hasChildren: boolean; active: boolean; created: number; onAdd?(): void; onChanged(): void }) {
  const { t, fmtNumber: fn } = useI18n();
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState("relevance");
  const [rows, setRows] = useState<SearchRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { params } = useLocation();
  const replaceRoute = useReplaceRoute();
  const [selected, setSelected] = useState<string | null>(() => params.get("item"));
  const shownSelected = useRetainedValue(selected);
  const { editorRef, requestExit } = useItemEditor();
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [decks, setDecks] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);

  const phone = usePhone();
  const [typeNames, setTypeNames] = useState<Map<string, string>>(new Map());
  const [terms, setTerms] = useState<Set<string>>(new Set());
  const [sorting, setSorting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!phone || !selected || !editing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault();
      requestExit(() => setEditing(false));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phone, selected, editing, requestExit]);
  const scoped = [deckTerm(deck), query.trim() && `(${query.trim()})`, ...terms].filter(Boolean).join(" ");
  type CardsRequest = { target: number; mode: "reset" | "refresh" | "more" };
  const pending = useRef<CardsRequest | null>(null);
  // Without a count this starts over at the first page; with one it re-reads everything listed.
  const run = useCallback(async (targetCount?: number) => {
    const request: CardsRequest = targetCount === undefined || pending.current?.mode === "reset"
      ? { target: CARDS_PAGE, mode: "reset" }
      : { target: Math.max(targetCount, pending.current?.target ?? 0), mode: pending.current?.mode ?? "refresh" };
    pending.current = request;
    setLoadingMore(request.mode === "more");
    try {
      const collected: SearchRow[] = [];
      const seen = new Set<number>();
      let offset = 0;
      let totalCount = 0;
      while (offset < request.target) {
        const chunk = Math.min(CARDS_PAGE, request.target - offset);
        const r = await api.search(scoped, { limit: chunk, offset, order });
        if (pending.current !== request) return;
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
      // A new sort page, a move or a suspension can remove selected rows.
      const visible = new Set(collected.map((r) => r.itemId));
      setChecked((current) => current.size ? new Set([...current].filter((id) => visible.has(id))) : current);
      setRows(collected);
      setTotal(totalCount);
      setError(null);
    } catch (e) {
      if (pending.current !== request) return;
      setError((e as Error).message.replace(/^search: /, ""));
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setLoadingMore(false);
      }
    }
  }, [scoped, order]);

  const loadMore = useCallback(async () => {
    if (loadingMore || (total != null && rows.length >= total) || (pending.current && pending.current.mode !== "refresh")) return;
    const target = rows.length + CARDS_PAGE;
    setLoadingMore(true);
    // A refresh under way reads the next page too, so neither discards the other's rows.
    if (pending.current) {
      pending.current.target = target;
      pending.current.mode = "more";
      return;
    }
    const request: CardsRequest = { target, mode: "more" };
    pending.current = request;
    try {
      const r = await api.search(scoped, { limit: CARDS_PAGE, offset: rows.length, order });
      if (pending.current !== request) return;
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
      if (pending.current !== request) return;
      setError((e as Error).message.replace(/^search: /, ""));
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setLoadingMore(false);
      }
    }
  }, [loadingMore, total, rows.length, scoped, order]);

  useEffect(() => {
    pending.current = { target: CARDS_PAGE, mode: "reset" };
    setLoadingMore(false);
    const t = setTimeout(() => void run(), 180);
    return () => {
      clearTimeout(t);
      pending.current = null;
    };
  }, [run]);
  // A new card joins the list without losing the pages already open.
  const createdSeen = useRef(created);
  useEffect(() => {
    if (createdSeen.current === created) return;
    createdSeen.current = created;
    refresh.current();
  }, [created]);
  // A selection made under another search would act on cards that are no longer listed.
  useEffect(() => setChecked(new Set()), [query, terms]);

  const metaSeq = useRef(0);
  const reloadMeta = () => {
    const seq = ++metaSeq.current;
    api.decks().then((d) => { if (seq === metaSeq.current) setDecks(d.map((x) => x.name)); }).catch(() => {});
    api.tags().then((t) => { if (seq === metaSeq.current) setTags(t.map((x) => x.tag)); }).catch(() => {});
  };
  useEffect(reloadMeta, [created]);
  useEffect(() => {
    if (!phone) return;
    let live = true;
    api.types().then((all) => { if (live) setTypeNames(new Map(all.map((type) => [type.id, builtinTypeName(type, t)]))); }).catch(() => {});
    return () => { live = false; };
  }, [phone, t]);
  useScreenRefresh(() => {
    reloadMeta();
    refresh.current();
  });

  const open = (id: string | null) => {
    setSelected(id);
    const p = new URLSearchParams(params);
    if (id) p.set("item", id);
    else p.delete("item");
    replaceRoute(`/deck?${p}`, { preserveScroll: true });
  };

  useEffect(() => {
    if (!active) return;
    const h = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || selected || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "k") return;
      if (searchRef.current?.closest("[inert], .notes-split.is-multi .note-pane:not(.is-focus)")) return;
      if (e.target instanceof Element && e.target !== searchRef.current && e.target.closest("input, textarea, select, [contenteditable], .cm-editor, [data-agent-panel]")) return;
      if (document.querySelector('[role=dialog], [role=alertdialog], [role=menu], [role=listbox], dialog[open]')) return;
      e.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [active, selected]);

  const refresh = useRef<() => void>(() => {});
  refresh.current = () => void run(Math.max(CARDS_PAGE, rows.length));
  const changed = () => {
    refresh.current();
    reloadMeta();
    onChanged();
  };

  const items = useMemo(() => groupItems(rows), [rows]);
  const allChecked = items.length > 0 && items.every((r) => checked.has(r.itemId));
  const toggleRow = useCallback((id: string) => setChecked((prev) => {
    const n = new Set(prev);
    n.has(id) ? n.delete(id) : n.add(id);
    return n;
  }), []);
  const openLatest = useRef(open);
  openLatest.current = open;
  const openRow = useCallback((id: string) => openLatest.current(id), []);
  const clearSearch = () => { setQuery(""); setTerms(new Set()); };
  const editor = shownSelected && (
    <ItemEditor
      key={shownSelected}
      ref={editorRef}
      id={shownSelected}
      closeAlways
      onBack={() => selected && requestExit(() => phone ? setEditing(false) : open(null))}
      decks={decks}
      deckNodes={deckNodes}
      tags={tags}
      onSaved={(stillDirty) => {
        if (!selected) return;
        changed();
        if (phone && !stillDirty) { setEditing(false); setRevision((n) => n + 1); }
      }}
      onDeleted={() => {
        if (!selected) return;
        setEditing(false);
        open(null);
        changed();
      }}
      onDuplicate={(newId) => {
        if (!selected) return;
        open(newId);
        changed();
      }}
    />
  );

  if (phone) return (
    <div>
      <SearchField
        ref={searchRef}
        containerClassName="browse-search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("decks.detail.searchPlaceholder")}
        aria-label={t("decks.detail.searchPlaceholder")}
        autoComplete="off"
        spellCheck={false}
        clear={query ? { label: t("decks.detail.clearSearch"), run: () => setQuery("") } : undefined}
      />
      <div className="pdr-rail" role="group" aria-label={t("notes.database.filter")}>
        {DECK_CHIPS.map(([label, term]) => (
          <button key={term} type="button" className="pdr-chip" aria-pressed={terms.has(term)} onClick={() => {
            haptic("selection");
            setTerms((prev) => {
              const next = new Set(prev);
              next.has(term) ? next.delete(term) : next.add(term);
              return next;
            });
          }}>{t(label)}</button>
        ))}
        <button type="button" className="pdr-chip" aria-haspopup="dialog" aria-pressed={order !== "relevance"} onClick={() => { haptic("light"); setSorting(true); }}>
          {order === "relevance" ? t("editor.browse.sortBy") : t(`editor.order.${order}`)}<ChevronDown size={13} aria-hidden />
        </button>
      </div>
      {!!checked.size && (
        <BulkBar checked={checked} rows={rows} decks={decks} tags={tags} onClear={() => setChecked(new Set())} onDone={changed} onDeleted={(ids) => selected && ids.includes(selected) && open(null)} />
      )}
      {error ? (
        <PhoneLoadError title={t("editor.browse.loadErrorTitle")} message={error} onRetry={() => { setError(null); void run(); }}>
          {(query || terms.size > 0) && <button type="button" className="pdr-btn" onClick={clearSearch}>{t("decks.detail.clearSearch")}</button>}
        </PhoneLoadError>
      ) : total == null ? (
        <PhoneListSkeleton rows={5} label={t("decks.common.loading")} />
      ) : !items.length ? (
        <div className="pdr-state">
          <h2>{t("decks.detail.noMatchesTitle")}</h2>
          <p>{t("decks.detail.noMatchesBody")}</p>
          <div className="pdr-state-actions"><button type="button" className="pdr-btn" onClick={clearSearch}>{t("editor.browse.clearFilters")}</button></div>
        </div>
      ) : (
        <>
          <p className="pb-1 text-[13px] text-muted-foreground tabular" aria-live="polite">
            {total > rows.length ? t("decks.detail.cardsCountShowing", { count: total, n: fn(total), shown: fn(rows.length) }) : t("decks.common.cardsCount", { count: total, n: fn(total) })}
          </p>
          {items.map((r) => (
            <PhoneCardRow
              key={r.itemId}
              row={r}
              meta={[r.deck === deck ? "" : r.deck.slice(deck.length + 2).split("::").join(" › "), ...r.tags.filter((tag) => tag !== "flagged").map((tag) => `#${tag}`)].filter(Boolean).join(" · ") || (typeNames.get(r.type) ?? "")}
              selecting={checked.size > 0}
              checked={checked.has(r.itemId)}
              onOpen={openRow}
              onToggle={toggleRow}
            />
          ))}
          {total > rows.length && (
            <div className="flex justify-center py-5">
              <button type="button" className="pdr-btn" disabled={loadingMore} onClick={() => void loadMore()}>{t("decks.detail.showMore", { n: fn(Math.min(CARDS_PAGE, total - rows.length)) })}</button>
            </div>
          )}
        </>
      )}
      <PhonePickSheet open={sorting} onClose={() => setSorting(false)} title={t("editor.browse.sortBy")} value={order} onPick={setOrder} options={ORDERS.map(([value]) => ({ value, label: t(`editor.order.${value}`) }))} />
      {/* Outside the tab panel, whose entrance animation would trap a fixed page. */}
      {selected && !editing && createPortal(
        <PhoneCardInspector
          id={selected}
          backLabel={leafOf(deck)}
          items={items}
          decks={deckNodes ?? []}
          revision={revision}
          onClose={() => open(null)}
          onEdit={() => setEditing(true)}
          onStep={open}
          onChanged={() => { setRevision((n) => n + 1); changed(); }}
        />,
        document.body,
      )}
      {selected && editing && createPortal(<section className="fixed inset-0 z-40 overflow-y-auto bg-background m-nav-push">{editor}</section>, document.body)}
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2">
          <SearchField
            ref={searchRef}
            containerClassName="flex-1"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("decks.detail.searchPlaceholder")}
            aria-label={t("decks.detail.searchPlaceholder")}
            className={query ? "font-mono text-[13px] phone:text-base" : undefined}
            clear={query ? { label: t("decks.detail.clearSearch"), run: () => setQuery("") } : undefined}
          />
          {onAdd && <Action variant="outline" onClick={onAdd} aria-label={t("decks.detail.addCard")}><Plus className="size-4" /><span className="hidden min-[420px]:inline">{t("decks.detail.addShort")}</span></Action>}
        </div>
        <SearchHints onPick={(h) => setQuery((q) => (q ? `${q} ${h}` : h))} />
      </div>

        <Section>
          <div className="flex min-h-11 items-center gap-2.5 border-b border-[var(--et-hairline)] px-3 text-xs text-muted-foreground sm:px-4">
            <CheckBox checked={allChecked} label={t("decks.detail.selectAll")} onClick={() => setChecked(allChecked ? new Set() : new Set(items.map((r) => r.itemId)))} />
            <span className="tabular min-w-0 truncate">
              {error ? (
                <span className="text-destructive">{error}</span>
              ) : total == null ? (
                t("decks.common.loading")
              ) : total > rows.length ? (
                t("decks.detail.cardsCountShowing", { count: total, n: fn(total), shown: fn(rows.length) })
              ) : (
                t("decks.common.cardsCount", { count: total, n: fn(total) })
              )}
            </span>
            <div className="flex-1" />
            <OrderSelect value={order} onChange={setOrder} />
          </div>
          <BulkBar
            checked={checked}
            rows={rows}
            decks={decks}
            tags={tags}
            onClear={() => setChecked(new Set())}
            onDone={changed}
            onDeleted={(ids) => selected && ids.includes(selected) && open(null)}
          />
          {total == null && !error && (
            <div className="flex flex-col gap-2.5 p-3.5" aria-label={t("decks.common.loading")}>
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex flex-col gap-2 py-1.5">
                  <div className="m-shimmer h-4 rounded-full" style={{ width: `${55 + ((i * 17) % 32)}%` }} />
                  <div className="m-shimmer h-3 w-28 rounded-full" />
                </div>
              ))}
            </div>
          )}
          {items.map((r) => (
            <CardRow
              key={r.itemId}
              row={r}
              active={selected === r.itemId}
              checked={checked.has(r.itemId)}
              hideDeck={!hasChildren}
              onOpen={openRow}
              onToggle={toggleRow}
            />
          ))}
          {total != null && !items.length && !error && (
            <EmptyState inset title={t("decks.detail.noMatchesTitle")} action={<Button variant="outline" size="sm" onClick={() => setQuery("")}>{t("decks.detail.clearSearch")}</Button>}>{t("decks.detail.noMatchesBody")}</EmptyState>
          )}
          {total != null && total > rows.length && (
            <button
              className="flex h-12 w-full items-center justify-center border-t border-[var(--et-hairline)] text-sm text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground disabled:opacity-50"
              disabled={loadingMore}
              onClick={() => void loadMore()}
            >
              {t("decks.detail.showMore", { n: fn(Math.min(CARDS_PAGE, total - rows.length)) })}
            </button>
          )}
        </Section>

      <Sheet open={Boolean(selected)} onOpenChange={(o) => !o && requestExit(() => open(null))}>
        <SheetContent side="right" showCloseButton={false} className="w-full gap-0 overflow-y-auto p-0 sm:max-w-none lg:w-[min(56rem,calc(100vw-8rem))]">
          <SheetTitle className="sr-only">{t("decks.detail.editCardTitle")}</SheetTitle>
          <SheetDescription className="sr-only">{t("decks.detail.editCardDescription")}</SheetDescription>
          {shownSelected && (
            <div className="pb-[env(safe-area-inset-bottom)]">
              {editor}
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
