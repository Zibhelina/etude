import { useVisibleInterval } from "@/lib/use-visible-interval";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useScreenRefresh } from "@/lib/screen-refresh";
import { Archive, ArchiveRestore, ArrowUpToLine, BarChart3, CalendarClock, Check, ChevronDown, ChevronLeft, ChevronRight, Download, Eye, FastForward, FolderInput, ImagePlus, Library, Pencil, Play, Plus, Search, Smile, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Action, Panel, SearchField, ViewTabs } from "@/components/ui/workspace";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Markdown } from "@/components/markdown";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { BulkBar, CheckBox, groupItems, ItemEditor, ItemRow, OrderSelect, SearchHints, useItemEditor } from "@/components/item-editor";
import { DeckOptions, formatDeadline, type DeckFull } from "@/components/deck-options";
import { api, type DeckNode, type LearnerSummary, type Preset, type SearchRow } from "@/lib/api";
import { SkinButton, SkinCard, SkinDialog } from "@/components/deck-skin";
import { defaultEditorialSkin, skinUrl } from "@/lib/deck-skins";
import { useDeckCoverShape, useDeckDetailLayout } from "@/lib/deck-cover-shape";
import "./decks-ui.css";
import { etudeDownload, useEtudeSrc } from "@/lib/local-url";
import { fmtNumber, t as tr, useI18n } from "@/lib/i18n";
import { navigate, useLocation, useReplaceRoute } from "@/lib/router";
import { cn } from "@/lib/utils";
import { Block, Breadcrumb, EmptyState, LinkRow, Page, Section } from "@/components/page";
import { DeckArt, DeckCounts, DeckTally, useDeckComposer } from "@/pages/deck-helpers";
import { ChangeIconDialog, DeckIcon } from "@/components/deck-icon";
import { hasPicture } from "@/lib/deck-icons";
import { childrenOf, clashes, leafOf, moveDeck, MoveDeckDialog, parentOf } from "@/components/move-deck";
import { usePhone } from "@/lib/phone";
import { DeckList } from "@/components/phone-decks";
import { Mark, PhoneTitle } from "@/components/phone-shell";
import { DeckMenu, useDeckActions } from "@/components/deck-actions";
import { trackEvent } from "@/lib/telemetry";
import { useRetainedValue } from "@/lib/motion-presence";
import { studyRemainingCounts } from "@/lib/study-counts";

const enc = encodeURIComponent;

function rich(template: string, node: React.ReactNode) {
  const i = template.indexOf("\0");
  if (i < 0) return template;
  return <>{template.slice(0, i)}{node}{template.slice(i + 1)}</>;
}

const DECK_TABS: ["overview" | "cards" | "options" | "manage", string][] = [
  ["overview", "decks.detail.tabOverview"],
  ["cards", "decks.detail.tabCards"],
  ["options", "decks.common.options"],
  ["manage", "decks.detail.tabManage"],
];

export function DeckPage({ name }: { name: string }) {
  const { t } = useI18n();
  const [deck, setDeck] = useState<DeckFull | null>(null);
  const [allDecks, setDecks] = useState<DeckNode[]>([]);
  const decks = useMemo(() => allDecks.filter((node) => node.archived === deck?.archived), [allDecks, deck?.archived]);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const { params } = useLocation();
  const replaceRoute = useReplaceRoute();
  const [tab, setTab] = useState(() => params.get("tab") ?? "overview");
  const phone = usePhone();

  // Keep the open tab in the URL so reloads and links land on it.
  const switchTab = (t: string) => {
    setTab(t);
    const p = new URLSearchParams(params);
    if (t === "overview") p.delete("tab");
    else p.set("tab", t);
    if (t !== "cards") p.delete("item");
    replaceRoute(`/deck?${p}`);
  };

  const loadTags = () =>
    api
      .deckTags(name)
      .then((r) => setTags(r.tags))
      .catch(() =>
        api
          .search(`deck:"${name}"`, { limit: 1000 })
          .then((r) => setTags([...new Set(r.rows.flatMap((x) => x.tags))].sort()))
          .catch(() => {}),
      );

  const reloadSeq = useRef(0);
  const reload = async () => {
    const seq = ++reloadSeq.current;
    try {
      const [d, all, p] = await Promise.all([api.deck(name), api.decks(true), api.presets()]);
      if (seq !== reloadSeq.current) return;
      setDeck(d);
      setDecks(all);
      setPresets(p);
      setError(null);
    } catch (e) {
      if (seq === reloadSeq.current) setError((e as Error).message);
    }
  };
  useEffect(() => {
    trackEvent("deck.open", { screen: "deck", deckName: name });
    reload();
    // Only tags used inside this deck are useful for custom study.
    loadTags();
    const onFocus = () => reload();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [name]);

  const node = decks.find((d) => d.name === deck?.name);
  const children = useMemo(() => (deck ? decks.filter((d) => d.name.startsWith(deck.name + "::")) : []), [decks, deck?.name]);

  const [created, setCreated] = useState(0);
  const changed = () => { void reload(); void loadTags(); };
  useScreenRefresh(changed);
  const { composer, start, open } = useDeckComposer(() => {
    setCreated((n) => n + 1);
    changed();
  }, deck?.name);
  // A Study handoff is a one-shot intent, not a tab or a persistent route.
  const add = params.get("add") === "1";
  useEffect(() => {
    if (!add || !deck) return;
    const next = new URLSearchParams(params);
    next.delete("add");
    replaceRoute(`/deck?${next}`);
    if (!deck.archived) start();
  }, [add, deck, params, replaceRoute, start]);

  const page = (body: React.ReactNode) => phone
    ? <div>{composer}{body}</div>
    : <Page className="dk-page dk-canvas is-narrow">{composer}{body}</Page>;
  if (error && !deck) return page(
    <EmptyState title={t("decks.detail.openErrorTitle")} action={<Button variant="outline" size="sm" onClick={() => navigate("/?library=1")}>{t("decks.detail.backToDecks")}</Button>}>{error}</EmptyState>,
  );
  if (!deck && !phone) return page(<DetailSkeleton compact={tab === "options"} label={t("decks.common.loading")} />);
  if (!deck) return page(
    <div className="phone:px-5">
      <div className="et-shimmer h-4 w-40 rounded-full" />
      <div className="et-shimmer mt-4 h-8 w-72 rounded-xl" />
      <div className="et-shimmer mt-8 h-28 rounded-[24px]" />
    </div>,
  );

  const parts = deck.name.split("::");
  const nodeCounts = studyRemainingCounts(node);
  const work = nodeCounts.total;
  const back = parts.length > 1 ? parts.slice(0, -1).join("::") : "";
  const breadcrumb = <Breadcrumb items={[{ label: deck.archived ? t("decks.common.archive") : t("decks.common.decks"), onClick: () => navigate(deck.archived ? "/?library=1&archive=1" : "/?library=1") }, ...parts.slice(0, -1).map((p, i) => ({ label: p, onClick: () => navigate(`/deck?name=${enc(parts.slice(0, i + 1).join("::"))}`) }))]} />;
  const updateSkin = (skin: string | null) => setDeck((d) => d && { ...d, config: { ...d.config, skin } });
  const empty = node?.cards === 0;
  const firstCard = empty && !deck.archived && (
    <section className="deck-entry">
      <h2>{t("deckEntry.start")}</h2>
      <div className="deck-entry-actions">
        <Button onClick={() => start()}><Plus />{t("deckEntry.first")}</Button>
        <Button variant="outline" onClick={() => start("paste")}>{t("deckEntry.paste")}</Button>
      </div>
    </section>
  );
  const description = (
    <TextSection
      title={t("decks.detail.descriptionTitle")}
      empty={t("decks.detail.descriptionEmpty")}
      value={deck.description}
      markdown
      onSave={async (description) => {
        await api.updateDeck(deck.name, { description });
        await reload();
      }}
    />
  );
  const overviewText = (!empty || deck.description.trim()) && description;
  const cardsTab = empty ? firstCard || <p>{t("decks.detail.noCardsTitle")}</p> : (
    <DeckCards
      deck={deck.name}
      hasChildren={children.length > 0}
      active={tab === "cards" && !open}
      created={created}
      onAdd={deck.archived ? undefined : () => start()}
      onChanged={changed}
    />
  );
  const optionsTab = (
    <DeckOptions deck={deck} decks={decks} presets={presets} onChanged={reload}
      renderInstructions={(canAdd) => {
        const sources = allDecks.filter((d) => deck.name.startsWith(d.name + "::") && d.instructions.trim());
        if (deck.instructions.trim() || canAdd) sources.unshift(deck);
        if (!sources.length) return null;
        return (
          <details className="group/advanced">
            <summary className="flex cursor-pointer list-none items-center gap-2 py-2 text-sm font-medium">
              <ChevronRight className="size-4 group-open/advanced:rotate-90" />{t("wave1.advanced")}
            </summary>
            <div className="mt-4 space-y-5">
              <h3 className="font-semibold">{t("wave1.aiGrading")}</h3>
              {sources.map((source) => (
                <TextSection
                  key={source.id}
                  title={sources.length > 1 || source.id !== deck.id ? source.name : t("decks.detail.instructionsTitle")}
                  help={children.length || source.id !== deck.id ? t("deckEntry.instructionsWithSubdecks") : t("deckEntry.instructions")}
                  empty={t("decks.detail.instructionsEmpty")}
                  value={source.instructions}
                  mono
                  onSave={async (instructions) => {
                    await api.updateDeck(source.name, { instructions });
                    await reload();
                  }}
                />
              ))}
            </div>
          </details>
        );
      }}
    />
  );
  const manageTab = (
    <div className="space-y-6">
      {!overviewText && description}
      <DangerZone deck={deck} decks={decks} hasChildren={children.length > 0} onMoved={(to) => navigate(`/deck?name=${enc(to)}&tab=manage`, { replace: true })} />
    </div>
  );
  const header = (
    <>
      <Header breadcrumb={breadcrumb} deck={deck} node={node} work={work} tags={tags} onSkinChange={updateSkin} phone={phone} compact={tab === "options"} onAdd={empty ? undefined : () => start()} subdecks={childrenOf(decks, deck.name).length} onChanged={reload} onRenamed={(to) => navigate(`/deck?name=${enc(to)}`, { replace: true })} />
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </>
  );

  if (phone)
    return page(
      <>
        <PhoneTitle
          back={{ label: deck.archived ? t("decks.common.archive") : back ? leafOf(back) : t("decks.common.decks"), onClick: () => navigate(deck.archived ? "/?library=1&archive=1" : back ? `/deck?name=${enc(back)}` : "/?library=1") }}
          kicker={parts.length > 2 ? parts.slice(0, -2).join(" › ") : undefined}
          title={leafOf(deck.name)}
          className="pb-1 [&_h1]:hidden"
        />
        <div className="px-5">
          {header}
        </div>
        <Tabs value={tab} onValueChange={switchTab} className="mt-7">
          <div className="sticky top-[calc(3rem+env(safe-area-inset-top))] z-10 border-b bg-background/95 px-5 backdrop-blur">
            <TabsList variant="line" className="h-11 w-full justify-start gap-5 overflow-x-auto rounded-none border-0 bg-transparent p-0">
              {DECK_TABS.map(([id, key]) => (
                <TabsTrigger key={id} value={id} className="h-11 flex-none rounded-none border-0 border-b-2 px-0 text-[15px] data-[state=active]:border-primary data-[state=active]:bg-transparent dark:data-[state=active]:bg-transparent">{t(key)}</TabsTrigger>
              ))}
            </TabsList>
          </div>
          <TabsContent value="overview" className="mt-0 flex flex-col gap-8 pb-4">
            {firstCard && <div className="px-5 pt-4">{firstCard}</div>}
            {children.length > 0 && <DeckList decks={decks} parent={deck.name} label={t("decks.detail.subdecks")} onChanged={reload} />}
            {overviewText && <div className="px-5">{overviewText}</div>}
          </TabsContent>
          <TabsContent value="cards" className="mt-4 px-4">{cardsTab}</TabsContent>
          <TabsContent value="options" className="mt-6 px-4">{optionsTab}</TabsContent>
          <TabsContent value="manage" className="mt-6 px-4">{manageTab}</TabsContent>
        </Tabs>
      </>,
    );

  return page(
    <>
      {header}
      <Tabs value={tab} onValueChange={switchTab} className="mt-7">
        <TabsList className="dk-tabs">
          {DECK_TABS.map(([id, key]) => <TabsTrigger key={id} value={id}>{t(key)}</TabsTrigger>)}
        </TabsList>

        <TabsContent value="overview" className="mt-6 flex flex-col gap-8">
          {firstCard}
          {children.length > 0 && <Subdecks parent={deck.name} decks={children} />}
          {overviewText}
        </TabsContent>

        <TabsContent value="cards" className="mt-6">
          {cardsTab}
        </TabsContent>

        <TabsContent value="options" className="mt-6">
          {optionsTab}
        </TabsContent>

        <TabsContent value="manage" className="mt-6">
          {manageTab}
        </TabsContent>
      </Tabs>
    </>,
  );
}

const CARDS_PAGE = 200;

/** Every card in the deck and its subdecks, with the same rows, filters and editor as Browse. */
function DeckCards({ deck, hasChildren, active, created, onAdd, onChanged }: { deck: string; hasChildren: boolean; active: boolean; created: number; onAdd?(): void; onChanged(): void }) {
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

  const scoped = query.trim() ? `deck:"${deck}" (${query.trim()})` : `deck:"${deck}"`;
  const runSeq = useRef(0);
  const run = useCallback(async (targetCount = CARDS_PAGE) => {
    const seq = ++runSeq.current;
    try {
      const collected: SearchRow[] = [];
      const seen = new Set<number>();
      let offset = 0;
      let totalCount = 0;
      while (offset < targetCount) {
        const chunk = Math.min(CARDS_PAGE, targetCount - offset);
        const r = await api.search(scoped, { limit: chunk, offset, order });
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
      // A new sort page, a move or a suspension can remove selected rows.
      const visible = new Set(collected.map((r) => r.itemId));
      setChecked((current) => current.size ? new Set([...current].filter((id) => visible.has(id))) : current);
      setRows(collected);
      setTotal(totalCount);
      setError(null);
    } catch (e) {
      if (runSeq.current !== seq) return;
      setError((e as Error).message.replace(/^search: /, ""));
    }
  }, [scoped, order]);

  const loadMore = useCallback(async () => {
    if (loadingMore || (total != null && rows.length >= total)) return;
    const seq = runSeq.current;
    setLoadingMore(true);
    try {
      const r = await api.search(scoped, { limit: CARDS_PAGE, offset: rows.length, order });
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
      setError((e as Error).message.replace(/^search: /, ""));
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, total, rows.length, scoped, order]);

  useEffect(() => {
    const t = setTimeout(() => void run(CARDS_PAGE), 180);
    return () => {
      clearTimeout(t);
      runSeq.current++;
    };
  }, [run, created]);
  // A selection made under another search would act on cards that are no longer listed.
  useEffect(() => setChecked(new Set()), [query]);

  const metaSeq = useRef(0);
  const reloadMeta = () => {
    const seq = ++metaSeq.current;
    api.decks().then((d) => { if (seq === metaSeq.current) setDecks(d.map((x) => x.name)); }).catch(() => {});
    api.tags().then((t) => { if (seq === metaSeq.current) setTags(t.map((x) => x.tag)); }).catch(() => {});
  };
  useEffect(reloadMeta, [created]);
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
          {items.map((r) => (
            <ItemRow
              key={r.itemId}
              row={r}
              active={selected === r.itemId}
              checked={checked.has(r.itemId)}
              hideDeck={!hasChildren}
              className="min-h-14 py-3 last:border-b-0 sm:px-4"
              onOpen={() => open(r.itemId)}
              onToggle={() =>
                setChecked((prev) => {
                  const n = new Set(prev);
                  n.has(r.itemId) ? n.delete(r.itemId) : n.add(r.itemId);
                  return n;
                })
              }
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
              <ItemEditor
                key={shownSelected}
                ref={editorRef}
                id={shownSelected}
                closeAlways
                onBack={() => selected && requestExit(() => open(null))}
                decks={decks}
                tags={tags}
                onSaved={() => selected && changed()}
                onDeleted={() => {
                  if (!selected) return;
                  open(null);
                  changed();
                }}
                onDuplicate={(newId) => {
                  if (!selected) return;
                  open(newId);
                  changed();
                }}
              />
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function Header({ deck, node, work, tags, breadcrumb, onSkinChange, onRenamed, onChanged, onAdd, phone, compact, subdecks = 0 }: { deck: DeckFull; node?: DeckNode; work: number; tags: string[]; breadcrumb?: React.ReactNode; onSkinChange(skin: string | null): void; onRenamed(to: string): void; onChanged(): void; onAdd?(): void; phone?: boolean; compact?: boolean; subdecks?: number }) {
  const { t, fmtNumber: fn } = useI18n();
  const [detailLayout, setDetailLayout] = useDeckDetailLayout();
  const [coverShape, setCoverShape] = useDeckCoverShape();
  const [iconOpen, setIconOpen] = useState(false);
  const [skinOpen, setSkinOpen] = useState(false);
  const [failed, setFailed] = useState<string>();
  const { params } = useLocation();
  const skin = deck.config.skin;
  const src = useEtudeSrc(skinUrl(skin));
  const card = src && src !== failed ? <SkinCard src={src} skin={skin} onClick={() => setSkinOpen(true)} onError={() => setFailed(src)} /> : null;
  const addSkin = !card && <SkinButton skin={skin} onClick={() => setSkinOpen(true)} />;
  const replaceRoute = useReplaceRoute();
  const paramsRef = useRef(params);
  paramsRef.current = params;
  // The deck list's ⋯ → Rename lands here with ?rename=1.
  const [editing, setEditing] = useState(() => params.has("rename"));
  useEffect(() => {
    const p = new URLSearchParams(paramsRef.current);
    if (p.has("rename")) { p.delete("rename"); replaceRoute(`/deck?${p}`); }
  }, [replaceRoute]);
  const leaf = deck.name.split("::").at(-1)!;
  const parent = deck.name.split("::").slice(0, -1).join("::");
  const [text, setText] = useState(leaf);
  useEffect(() => setText(leaf), [leaf]);

  const rename = async () => {
    const trimmed = text.trim();
    if (!trimmed || trimmed === leaf) return setEditing(false);
    // Typing "::" moves the deck; a bare name stays under the same parent.
    const to = trimmed.includes("::") ? trimmed : parent ? `${parent}::${trimmed}` : trimmed;
    try {
      const d = await api.updateDeck(deck.name, { name: to });
      toast.success(t("decks.detail.renamedToast", { name: d.name.split("::").pop() ?? d.name }));
      setEditing(false);
      onRenamed(d.name);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const deckActions = useDeckActions(() => navigate(deck.archived ? "/?library=1&archive=1" : "/?library=1"));
  const deadline = deck.resolved.deadline && new Date(deck.resolved.deadline) > new Date() ? deck.resolved.deadline : null;
  const phoneMeta = [
    ...(node?.cards ? [t("decks.common.cardsCount", { count: node.cards, n: fn(node.cards) })] : []),
    ...(subdecks ? [t("decks.common.subdecksCount", { count: subdecks, n: fn(subdecks) })] : []),
    ...(node?.doneToday ? [t("decks.detail.doneTodayPart", { n: fn(node.doneToday) })] : []),
  ].join(" · ");

  const dialogs = (
    <>
      <SkinDialog deck={deck.name} skin={skin} open={skinOpen} onOpenChange={setSkinOpen} onSaved={(value) => {
        setFailed(undefined);
        onSkinChange(value);
      }} />
      <ChangeIconDialog deck={deck.name} icon={deck.icon ?? null} counts={node} open={iconOpen} onOpenChange={setIconOpen} onSaved={onChanged} />
    </>
  );
  const nameField = (
    <div className="flex items-center gap-2">
      <Input
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") rename();
          if (e.key === "Escape") {
            setText(leaf);
            setEditing(false);
          }
        }}
        aria-label={t("decks.newDialog.namePlaceholder")}
        className="h-10 text-2xl font-semibold tracking-tight md:text-2xl"
      />
      <Button size="icon" className="size-10 shrink-0" onClick={rename} aria-label={t("decks.detail.saveNameAria")}><Check /></Button>
      <Button size="icon" variant="outline" className="size-10 shrink-0" onClick={() => { setText(leaf); setEditing(false); }} aria-label={t("decks.common.cancel")}><X /></Button>
    </div>
  );
  const notices = (
    <>
      {!deck.archived && deadline && <Countdown deadline={deadline} margin={deck.resolved.deadlineMargin} />}
      {!!node?.cards && !deck.archived && deck.resolved.mode !== "watch" && (deck.resolved.adaptiveChallenge || deck.resolved.adaptivePace) && <AdaptiveSummary deck={deck.name} hasNew={(node?.new ?? 0) > 0} />}
      {!deck.archived && !work && node && node.cards > 0 && (
        <p className="mt-4 text-sm text-muted-foreground">
          {node.nextDue ? t("decks.detail.nothingDueNext", { when: relativeShort(node.nextDue) }) : t("decks.detail.nothingDueCustom")}
        </p>
      )}
    </>
  );

  if (!phone) {
    const isSubdeck = deck.name.includes("::");
    const art = src && src !== failed
      ? { src, skin }
      : isSubdeck
        ? { src: null, skin: null }
        : { src: skinUrl(defaultEditorialSkin(deck.name)), skin: null };
    const topic = deck.description.split("\n").find((line) => line.trim())?.replace(/[*_`#>$]/g, "").trim();
    const tool = (label: string, icon: React.ReactNode, onClick: () => void) => (
      <button type="button" className="dk-tool" aria-label={label} title={label} onClick={onClick}>{icon}</button>
    );
    const cardStackMode = detailLayout === "card" && !compact;
    const primaryAction = deck.resolved.mode === "watch" ? (
      <Button title={t("decks.detail.watchTitle")} onClick={() => navigate(`/watch?deck=${enc(deck.name)}`)}><Eye />{t("decks.common.watch")}</Button>
    ) : work ? (
      <Button onClick={() => navigate(`/study?deck=${enc(deck.name)}`)}><Play className="size-3.5 fill-current" />{t("decks.detail.studyCount", { n: fn(work) })}</Button>
    ) : (
      <Button title={t("decks.detail.practiceAheadTitle")} onClick={() => navigate(`/study?deck=${enc(deck.name)}&ahead=1`)}><FastForward />{t("decks.common.practiceAhead")}</Button>
    );

    return (
      <header className={cardStackMode ? "dk-detail-header is-card-stack" : "dk-detail-header"}>
        {dialogs}
        {deckActions.deleteDialog}
        {cardStackMode && art.src && (
          <div className="dk-stack-backdrop" aria-hidden>
            <DeckArt skin={skin} name={deck.name} />
          </div>
        )}
        <div className="dk-topbar">
          <div className="dk-back"><ChevronLeft size={16} aria-hidden />{breadcrumb}</div>
          <div className="dk-topbar-tools">
            {!compact && (
              <>
                <div className="dk-seg dk-seg-sm" role="group" aria-label="Deck layout">
                  <button type="button" aria-pressed={detailLayout === "card"} onClick={() => setDetailLayout("card")}>Card</button>
                  <button type="button" aria-pressed={detailLayout === "split"} onClick={() => setDetailLayout("split")}>Split</button>
                </div>
                <div className="dk-seg dk-seg-sm" role="group" aria-label="Cover shape">
                  <button type="button" aria-pressed={coverShape === "square"} onClick={() => setCoverShape("square")}>1:1</button>
                  <button type="button" aria-pressed={coverShape === "card"} onClick={() => setCoverShape("card")}>3:4</button>
                </div>
              </>
            )}
            <button type="button" className="dk-btn dk-btn-sm" onClick={() => setSkinOpen(true)} title={t(skin ? "decks.skin.change" : "decks.skin.add")}>
              <ImagePlus size={14} />{t("home.desktop.covers")}
            </button>
            {tool(t("decks.detail.renameDeckAria"), <Pencil size={16} />, () => setEditing(true))}
            {tool(t("decks.common.changeIcon"), <Smile size={16} />, () => setIconOpen(true))}
            <DeckMenu name={deck.name} archived={deck.archived} disabled={deckActions.busy}
              onArchive={() => deckActions.archive(deck.name, !deck.archived)} onDelete={() => deckActions.requestDelete(deck.name)}
              extra={[
                { icon: <Search />, label: t("decks.detail.browseCardsTitle"), onSelect: () => navigate(`/browse?q=${enc(`deck:"${deck.name}"`)}`) },
                { icon: <BarChart3 />, label: t("decks.common.stats"), onSelect: () => navigate(`/stats?deck=${enc(deck.name)}`) },
              ]} />
          </div>
        </div>

        {cardStackMode ? (
          <div className="dk-stack-hero" data-shape={coverShape}>
            <div className="dk-stack-deck" role="button" tabIndex={0} onClick={() => setSkinOpen(true)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSkinOpen(true); } }}
              title={t(skin ? "decks.skin.change" : "decks.skin.add")}>
              <span className="dk-stack-back" aria-hidden />
              <div className={art.src ? "dk-stack-face" : "dk-stack-face is-plain"}>
                {art.src && <SkinCard src={art.src} skin={art.skin} onClick={() => setSkinOpen(true)} onError={() => setFailed(art.src)} />}
                <div className="dk-stack-overlay" aria-hidden>
                  <span className="dk-stack-count">{t("decks.common.cardsCount", { count: node?.cards ?? 0, n: fn(node?.cards ?? 0) })}</span>
                  <div className="dk-stack-title">
                    {hasPicture(deck.icon) && <DeckIcon icon={deck.icon} size={26} />}
                    <strong>{leaf}</strong>
                  </div>
                  {topic && <p className="dk-stack-topic">{topic}</p>}
                  <span className="dk-stack-foot">
                    {subdecks > 0
                      ? t("decks.common.subdecksCount", { count: subdecks, n: fn(subdecks) })
                      : node?.doneToday
                        ? t("decks.detail.doneTodayPart", { n: fn(node.doneToday) })
                        : deck.archived
                          ? t("decks.detail.archivedBadge")
                          : t(skin ? "decks.skin.change" : "decks.skin.add")}
                  </span>
                </div>
              </div>
            </div>
            {editing && <div className="dk-stack-rename">{nameField}</div>}
            {!!node?.cards && <div className="dk-stack-tally"><DeckTally d={node} labels /></div>}
            {!!node?.cards && !deck.archived && (
              <div className="dk-hero-actions is-centered">
                {primaryAction}
                {onAdd && (
                  <button type="button" className="dk-stack-add" onClick={onAdd} aria-label={t("decks.detail.addCards")} title={t("decks.detail.addCards")}>
                    <Plus size={18} />
                  </button>
                )}
                {node.home && node.home !== "queue" && deck.resolved.mode !== "watch" && (
                  <Button variant="outline" onClick={() => navigate(`/home?deck=${enc(deck.name)}`)}><Library />{t("decks.detail.openHome")}</Button>
                )}
                {deck.resolved.mode !== "watch" && <CustomStudy deck={deck.name} tags={tags} adaptive={deck.resolved.adaptiveChallenge || deck.resolved.adaptivePace} />}
              </div>
            )}
          </div>
        ) : (
          <div className={art.src ? "dk-hero" : "dk-hero is-text-only"} data-compact={compact || undefined} data-shape={coverShape}>
            {art.src && (
              <div className="dk-hero-art">
                <div className="dk-aura" aria-hidden><DeckArt skin={skin} name={deck.name} /></div>
                <SkinCard src={art.src} skin={art.skin} onClick={() => setSkinOpen(true)} onError={() => setFailed(art.src)} />
              </div>
            )}
            <div className="dk-hero-info">
              <div className="dk-eyebrow">
                <span>{t("decks.common.cardsCount", { count: node?.cards ?? 0, n: fn(node?.cards ?? 0) })}</span>
                {subdecks > 0 && <span>{t("decks.common.subdecksCount", { count: subdecks, n: fn(subdecks) })}</span>}
                {!!node?.doneToday && <span>{t("decks.detail.doneTodayPart", { n: fn(node.doneToday) })}</span>}
                {deck.archived && <span>{t("decks.detail.archivedBadge")}</span>}
              </div>
              {editing ? nameField : (
                <h1 className="flex items-center gap-3">
                  {hasPicture(deck.icon) && !compact && <DeckIcon icon={deck.icon} size={36} />}
                  <span className="min-w-0">{leaf}</span>
                </h1>
              )}
              {topic && <p className="dk-topic">{topic}</p>}
              {!!node?.cards && <DeckTally d={node} labels />}
              {!!node?.cards && !deck.archived && (
                <div className="dk-hero-actions">
                  {primaryAction}
                  {node.home && node.home !== "queue" && deck.resolved.mode !== "watch" && (
                    <Button variant="outline" onClick={() => navigate(`/home?deck=${enc(deck.name)}`)}><Library />{t("decks.detail.openHome")}</Button>
                  )}
                  {onAdd && !compact && <Button variant="outline" onClick={onAdd}><Plus />{t("decks.detail.addCards")}</Button>}
                  {deck.resolved.mode !== "watch" && <CustomStudy deck={deck.name} tags={tags} adaptive={deck.resolved.adaptiveChallenge || deck.resolved.adaptivePace} />}
                </div>
              )}
            </div>
          </div>
        )}
        {notices}
      </header>
    );
  }

  return (
    <header className="deck-header lib-panel rounded-3xl p-5">
      {dialogs}
      <div className="deck-heading">
        <div className="deck-identity">
          {editing ? nameField : (
            <PhoneDeckHero deck={deck} node={node} work={work} card={card} addSkin={addSkin} meta={phoneMeta} onRename={() => setEditing(true)} onIcon={() => setIconOpen(true)} />
          )}
        </div>
        {!!node?.cards && <div className="deck-practice mt-4 flex flex-col gap-5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2">
            {deck.archived ? <span className="inline-flex items-center gap-2 py-2 text-sm text-muted-foreground"><Archive className="size-4" />{t("decks.detail.archivedBadge")}</span> : deck.resolved.mode === "watch" ? (
              <Button size="lg" className="flex-1 gap-2 px-6 sm:flex-none h-[3.25rem] rounded-full text-[16px] pointer-coarse:h-[3.25rem]" title={t("decks.detail.watchTitle")} onClick={() => navigate(`/watch?deck=${enc(deck.name)}`)}>
                <Eye className="size-4" />{t("decks.common.watch")}
              </Button>
            ) : (
              <>
                {node?.home && node.home !== "queue" && (
                  <Button size="lg" variant="outline" className="flex-1 gap-2 px-5 sm:flex-none h-[3.25rem] rounded-full text-[15px]" onClick={() => navigate(`/home?deck=${enc(deck.name)}`)}>
                    <Library className="size-4" />{t("decks.detail.openHome")}
                  </Button>
                )}
                <CustomStudy deck={deck.name} tags={tags} phone adaptive={deck.resolved.adaptiveChallenge || deck.resolved.adaptivePace} />
                {work ? (
                  <Button size="lg" className="flex-1 gap-2 px-6 sm:flex-none h-[3.25rem] rounded-full text-[16px] font-semibold pointer-coarse:h-[3.25rem]" onClick={() => navigate(`/study?deck=${enc(deck.name)}`)}>
                    <Play className="size-4 fill-current" />{t("decks.detail.studyCount", { n: fn(work) })}
                  </Button>
                ) : (
                  <Button size="lg" className="flex-1 gap-2 px-6 sm:flex-none h-[3.25rem] rounded-full text-[16px] font-semibold pointer-coarse:h-[3.25rem]" title={t("decks.detail.practiceAheadTitle")} onClick={() => navigate(`/study?deck=${enc(deck.name)}&ahead=1`)}>
                    <FastForward className="size-4" />{t("decks.common.practiceAhead")}
                  </Button>
                )}
              </>
            )}
          </div>
        </div>}
      </div>
      {deck.archived && !node?.cards && <p className="mt-4 text-sm text-muted-foreground">{t("decks.detail.archivedBadge")}</p>}
      {!card && phoneMeta && <p className="mt-3 text-center text-[13.5px] text-muted-foreground tabular">{phoneMeta}</p>}
      {notices}
    </header>
  );
}

/** Phone: with a skin, a compact album row (cover left, title + counts + meta right); without, the original stacked hero. */
function PhoneDeckHero({ deck, node, work, card, addSkin, meta, onRename, onIcon }: { deck: DeckFull; node?: DeckNode; work: number; card: React.ReactNode; addSkin: React.ReactNode; meta: string; onRename(): void; onIcon(): void }) {
  const { t, fmtNumber: fn } = useI18n();
  const watch = deck.resolved.mode === "watch";
  const counts = !node?.cards ? null : watch ? (
    <span className="text-[14px] text-muted-foreground">{t("decks.detail.tourSummary", { count: node?.cards ?? 0, n: fn(node?.cards ?? 0) })}</span>
  ) : node ? (
    <DeckCounts d={node} className="text-[13.5px]" note={!work && node.nextDue ? t("decks.detail.nextShort", { when: relativeShort(node.nextDue) }) : undefined} />
  ) : null;

  if (card) {
    return (
      <div className="flex items-center gap-4">
        {card}
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-1">
            <h1 className="lib-title min-w-0 flex-1 text-[1.55rem] leading-[1.15] font-semibold break-words">{leafOf(deck.name)}</h1>
            <div className="-mt-1.5 -mr-2 flex shrink-0">
              <button onClick={onIcon} aria-label={t("decks.common.changeIcon")} className="flex size-9 items-center justify-center rounded-full text-muted-foreground active:bg-accent"><Smile className="size-[17px]" /></button>
              <button onClick={onRename} aria-label={t("decks.detail.renameDeckAria")} className="flex size-9 items-center justify-center rounded-full text-muted-foreground active:bg-accent"><Pencil className="size-[17px]" /></button>
            </div>
          </div>
          {counts && <div className="mt-2">{counts}</div>}
          {meta && <p className="mt-1.5 text-[12.5px] text-muted-foreground tabular">{meta}</p>}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-start justify-between gap-2">
        {hasPicture(deck.icon) ? <DeckIcon icon={deck.icon} size={64} className="lib-art" /> : <span />}
        <div className="-mt-1 -mr-2 flex">
          {addSkin}
          <button onClick={onIcon} aria-label={t("decks.common.changeIcon")} className="flex size-10 items-center justify-center rounded-full text-muted-foreground active:bg-accent"><Smile className="size-[18px]" /></button>
          <button onClick={onRename} aria-label={t("decks.detail.renameDeckAria")} className="flex size-10 items-center justify-center rounded-full text-muted-foreground active:bg-accent"><Pencil className="size-[18px]" /></button>
        </div>
      </div>
      <div className={cn("flex items-center gap-3", hasPicture(deck.icon) && "mt-3")}>
        <h1 className="lib-title min-w-0 flex-1 text-[1.9rem] leading-[1.12] font-semibold break-words">{leafOf(deck.name)}</h1>
      </div>
      {counts && <div className="mt-2">{counts}</div>}
    </div>
  );
}

function relativeShort(iso: string) {
  const ms = new Date(iso).getTime() - Date.now();
  const m = Math.round(ms / 60000);
  if (m < 60) return tr("decks.detail.inMinutes", { n: fmtNumber(Math.max(1, m)) });
  const h = Math.round(m / 60);
  if (h < 24) return tr("decks.detail.inHours", { n: fmtNumber(h) });
  return tr("decks.detail.inDays", { n: fmtNumber(Math.round(h / 24)) });
}

function Countdown({ deadline, margin }: { deadline: string; margin: number }) {
  const { t, fmtNumber: fn } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  useVisibleInterval(() => setNow(Date.now()), 30_000);
  const ms = new Date(deadline).getTime() - now;
  const d = Math.floor(ms / 86400_000);
  const h = Math.floor((ms % 86400_000) / 3600_000);
  const m = Math.floor((ms % 3600_000) / 60_000);
  const left =
    d > 0
      ? t("decks.detail.countdownDaysHours", { days: fn(d), hours: fn(h) })
      : h > 0
        ? t("decks.detail.countdownHoursMinutes", { hours: fn(h), minutes: fn(m) })
        : t("decks.detail.countdownMinutes", { minutes: fn(m) });
  const untilParts = t("decks.detail.untilDeadline", { left: "\0", date: "\x01" }).split("\0");
  const afterLeft = (untilParts[1] ?? "").split("\x01");
  return (
    <div className="mt-6 flex items-center gap-3 rounded-[20px] border border-highlight/25 bg-highlight/[0.06] px-4 py-3.5">
      <CalendarClock className="size-5 shrink-0 text-highlight" />
      <div className="min-w-0 flex-1 text-sm">
        <span className="text-muted-foreground">
          {untilParts[0]}
          <span className="tabular font-medium text-highlight">{left}</span>
          {afterLeft[0]}
          <span className="whitespace-nowrap">{formatDeadline(deadline)}</span>
          {afterLeft[1] ?? ""}
        </span>
        <div className="text-xs text-muted-foreground">{t("decks.detail.examModeNote", { hours: fn(margin) })}</div>
      </div>
    </div>
  );
}

function CustomStudy({ deck, tags, phone, adaptive }: { deck: string; tags: string[]; phone?: boolean; adaptive?: boolean }) {
  const { t, fmtNumber: fn } = useI18n();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [count, setCount] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const go = (query: string) => navigate(`/study?deck=${enc(deck)}&q=${enc(query)}`);

  useEffect(() => {
    if (!open || !q.trim()) {
      setCount(null);
      setErr(null);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      api
        .search(`deck:"${deck}" (${q})`, { limit: 1 })
        .then((r) => {
          if (!live) return;
          setCount(r.total);
          setErr(null);
        })
        .catch((e) => {
          if (!live) return;
          setCount(null);
          setErr((e as Error).message.replace(/^search: /, ""));
        });
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, open, deck]);

  // Group tags by their first segment so long tag lists stay navigable.
  const groups = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const t of tags) {
      const head = t.split("::")[0];
      m.set(head, [...(m.get(head) ?? []), t]);
    }
    return [...m.entries()];
  }, [tags]);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="lg" className={cn("flex-1 gap-1.5 px-4 sm:flex-none", phone && "h-[3.25rem] flex-none rounded-full px-4 text-[15px] pointer-coarse:h-[3.25rem]")}>{phone ? t("decks.detail.customShort") : t("decks.detail.customStudy")}<ChevronDown className="size-4" /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64 sm:w-64" collisionPadding={16}>
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t("decks.detail.customMenuLabel")}</DropdownMenuLabel>
          <DropdownMenuItem className="h-10" onClick={() => go("is:due")}>{t("decks.detail.customDueOnly")}</DropdownMenuItem>
          <DropdownMenuItem className="h-10" onClick={() => go("is:new")}>{t("decks.detail.customNewOnly")}</DropdownMenuItem>
          <DropdownMenuItem className="h-10" onClick={() => go("rated:1:1")}>{t("decks.detail.customFailedToday")}</DropdownMenuItem>
          <DropdownMenuItem className="h-10" onClick={() => go("prop:lapses>=2")}>{t("decks.detail.customForgotten")}</DropdownMenuItem>
          {adaptive && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="h-10" onClick={() => navigate(`/study?${new URLSearchParams({ deck, placement: String(Date.now()) })}`)}>
                {t("decks.detail.findMyLevel")}
                <span className="ml-auto text-xs text-muted-foreground">{t("decks.detail.placementBadge")}</span>
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="h-10" disabled={!tags.length}>{t("decks.detail.byTag")}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-80 w-64 overflow-y-auto">
              {groups.map(([head, list], gi) => (
                <div key={head}>
                  {gi > 0 && <DropdownMenuSeparator />}
                  {list.length > 1 && (
                    <DropdownMenuItem className="h-9 font-medium" onClick={() => go(`tag:${head}`)}>{head} <span className="ml-auto text-xs text-muted-foreground">{t("decks.detail.tagGroupAll")}</span></DropdownMenuItem>
                  )}
                  {list.map((tag) => (
                    <DropdownMenuItem key={tag} className={cn("h-9 font-mono text-[12.5px]", list.length > 1 && "pl-5")} onClick={() => go(`tag:${tag}`)}>{list.length > 1 ? tag.slice(head.length + 2) || tag : tag}</DropdownMenuItem>
                  ))}
                </div>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="h-10" onClick={() => setOpen(true)}><Search />{t("decks.detail.anySearch")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("decks.detail.customStudy")}</DialogTitle>
            <DialogDescription>{t("decks.detail.customDialogDescription")}</DialogDescription>
          </DialogHeader>
          <div>
            <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && q.trim() && !err && go(q.trim())} placeholder="tag:exam::core is:due" className="h-10 font-mono text-[13px]" />
            <p className={cn("mt-1.5 min-h-4 text-xs", err ? "text-destructive" : "text-muted-foreground")}>
              {err ?? (count != null ? t("decks.detail.matchingCards", { count, n: fn(count) }) : "is:due · is:new · tag:x · rated:1:1 · prop:lapses>=2 · type:numeric")}
            </p>
          </div>
          <DialogFooter>
            <Button className="h-10" disabled={!q.trim() || !!err || count === 0} onClick={() => go(q.trim())}><Play className="size-4" />{t("decks.common.practice")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Subdecks({ parent, decks }: { parent: string; decks: DeckNode[] }) {
  const { t, fmtNumber: fn } = useI18n();
  const depth0 = parent.split("::").length;
  return (
    <section>
      <h2 className="dk-section-title">{t("decks.detail.subdecks")}</h2>
      {decks.map((d) => {
        const w = studyRemainingCounts(d).total;
        const kids = decks.filter((o) => parentOf(o.name) === d.name).length;
        const note = kids ? t("decks.common.subdecksCount", { count: kids, n: fn(kids) }) : t("decks.common.cardsCount", { count: d.cards, n: fn(d.cards) });
        const ownSkin = skinUrl(d.config?.skin) ? d.config?.skin : null;
        const open = () => navigate(`/deck?name=${enc(d.name)}`);
        return (
          <div key={d.id} className="lib-row dk-row is-child" style={{ "--depth": d.name.split("::").length - depth0 - 1 } as React.CSSProperties}
            onClick={(e) => { if (!(e.target as HTMLElement).closest("button")) open(); }}>
            {ownSkin ? <span className="dk-thumb"><DeckArt skin={ownSkin} name={d.name} /></span>
              : hasPicture(d.icon) ? <span className="dk-thumb"><DeckIcon icon={d.icon} size={32} /></span>
                : null}
            <div className="dk-name"><button onClick={open}>{leafOf(d.name)}</button><small className="max-sm:hidden">{note}</small></div>
            <DeckTally d={d} tracks="repeat(3, minmax(46px, auto))" />
            {!d.archived && d.cards > 0 ? (
              <button
                className={cn("lib-play dk-orb", !w && "dim")}
                onClick={() => navigate(d.mode === "watch" ? `/watch?deck=${enc(d.name)}` : d.home && d.home !== "queue" ? `/home?deck=${enc(d.name)}` : `/study?deck=${enc(d.name)}${w ? "" : "&ahead=1"}`)}
                aria-label={w ? t("decks.list.practiceDeckAria", { name: leafOf(d.name) }) : t("decks.list.practiceAheadDeckAria", { name: leafOf(d.name) })}
              >
                {w ? <Play size={13} className="translate-x-px fill-current" /> : <FastForward size={14} />}
              </button>
            ) : <span className="w-[34px] shrink-0" aria-hidden />}
          </div>
        );
      })}
    </section>
  );
}

/** The hero, tabs and first rows, in the places they load into. */
function DetailSkeleton({ compact, label }: { compact: boolean; label: string }) {
  const bone = (width: number | string, height: number, pill = false) => <span className={cn("et-shimmer dk-bone", pill && "is-pill")} style={{ width, height }} />;
  return (
    <div role="status" aria-busy="true" aria-label={label}>
      <div className="dk-topbar">{bone(96, 14)}{bone(142, 30, true)}</div>
      {compact ? (
        <div className="flex items-center gap-3.5">{bone(48, 48)}<div className="grid flex-1 gap-2">{bone(200, 22)}{bone(120, 12)}</div>{bone(116, 36, true)}</div>
      ) : (
        <div className="dk-hero">
          <div className="et-sk-plate" style={{ aspectRatio: "16 / 10" }} />
          <div className="dk-hero-info">{bone(130, 12)}{bone("58%", 34)}{bone("76%", 14)}{bone(210, 14, true)}<div className="dk-hero-actions">{bone(128, 42, true)}{bone(116, 42, true)}</div></div>
        </div>
      )}
      <div className="mt-7 flex h-[39px] items-center gap-7 border-b border-[var(--et-hairline)] px-3.5">{[62, 40, 52, 56].map((w, i) => <span key={i}>{bone(w, 13)}</span>)}</div>
      <div className="et-sk-plate mt-6 grid gap-3 p-5">{bone("34%", 14)}{bone("82%", 12)}{bone("66%", 12)}</div>
    </div>
  );
}

function TextSection({ title, help, empty, value, markdown, mono, onSave }: { title: string; help?: React.ReactNode; empty: string; value: string; markdown?: boolean; mono?: boolean; onSave(v: string): Promise<void> }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value);
  const [tab, setTab] = useState("write");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!editing) setText(value);
  }, [value, editing]);
  const save = async () => {
    setBusy(true);
    try {
      await onSave(text);
      setEditing(false);
      toast.success(t("decks.detail.sectionSaved", { title }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section
      bare
      title={title}
      description={help}
      aside={
        !editing && (
          <Action variant="ghost" className="-my-1.5 -mr-2" onClick={() => { setEditing(true); setTab("write"); }}>
            <Pencil className="size-3.5" />{t("decks.common.edit")}
          </Action>
        )
      }
    >
      {editing ? (
        <Panel>
          {markdown ? (
            <Tabs value={tab} onValueChange={setTab}>
              <ViewTabs className="mb-3">
                <TabsTrigger value="write">{t("decks.detail.tabWrite")}</TabsTrigger>
                <TabsTrigger value="preview">{t("decks.detail.tabPreview")}</TabsTrigger>
              </ViewTabs>
              <TabsContent value="write">
                <Textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} className="min-h-40" placeholder={t("decks.detail.markdownPlaceholder")} />
              </TabsContent>
              <TabsContent value="preview">
                <div className="min-h-40 rounded-[14px] border border-[var(--et-tile-border)] px-3.5 py-2.5 text-sm">{text.trim() ? <Markdown>{text}</Markdown> : <span className="text-muted-foreground">{t("decks.detail.nothingToPreview")}</span>}</div>
              </TabsContent>
            </Tabs>
          ) : (
            <Textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} className={cn("min-h-32", mono && "font-mono text-[13px]")} />
          )}
          <div className="mt-3 flex justify-end gap-2">
            <Action variant="ghost" onClick={() => { setText(value); setEditing(false); }}>{t("decks.common.cancel")}</Action>
            <Action disabled={busy || text === value} onClick={save}>{t("decks.common.save")}</Action>
          </div>
        </Panel>
      ) : value.trim() ? (
        <Panel className={cn("text-sm", mono && "font-mono text-[13px] whitespace-pre-wrap")}>{markdown ? <Markdown>{value}</Markdown> : value}</Panel>
      ) : (
        <button className="w-full rounded-[22px] border border-dashed border-[var(--et-tile-border)] bg-[var(--et-tile-bg)]/50 px-5 py-4 text-left text-sm text-muted-foreground transition-colors hover:bg-[var(--et-tile-bg)] hover:text-foreground" onClick={() => setEditing(true)}>
          {empty}
        </button>
      )}
    </Section>
  );
}

function DangerZone({ deck, decks, hasChildren, onMoved }: { deck: DeckFull; decks: DeckNode[]; hasChildren: boolean; onMoved(to: string): void }) {
  const { t } = useI18n();
  const [moving, setMoving] = useState(false);
  const parent = parentOf(deck.name);
  const topClash = !!parent && clashes(decks, deck.name, "");
  const deckActions = useDeckActions(() => navigate(deck.archived ? "/?library=1&archive=1" : "/?library=1"));
  return (
    <div className="flex flex-col gap-8">
      <Section title={t("decks.detail.manageElsewhere")}>
        <LinkRow icon={Library} title={t("decks.detail.browseCardsTitle")} description={t("decks.detail.browseCardsBody")} onClick={() => navigate(`/browse?q=${enc(`deck:"${deck.name}"`)}`)} />
        <LinkRow icon={BarChart3} title={t("decks.detail.statsTitle")} description={t("decks.detail.statsBody")} onClick={() => navigate(`/stats?deck=${enc(deck.name)}`)} />
      </Section>
      <Section title={t("decks.detail.placeInTree")}>
        <Block
          stackAside
          title={t("decks.detail.moveDeckTitle")}
          description={parent ? rich(t("decks.detail.moveDeckInside", { parent: "\0" }), <span className="text-foreground">{leafOf(parent)}</span>) : t("decks.detail.moveDeckTopLevel")}
          aside={
            <div className="flex flex-wrap gap-2">
              {parent && (
                <Button variant="outline" size="sm" className="gap-1.5" disabled={topClash} title={topClash ? t("decks.detail.topLevelClashTitle", { name: leafOf(deck.name) }) : undefined} onClick={async () => {
                  const to = await moveDeck(decks, deck.name, "", childrenOf(decks, "").indexOf(deck.name.split("::")[0]) + 1, () => {});
                  if (to) onMoved(to);
                }}>
                  <ArrowUpToLine className="size-4" />{t("decks.common.makeOwnDeck")}
                </Button>
              )}
              <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setMoving(true)}><FolderInput className="size-4" />{t("decks.common.moveTo")}</Button>
            </div>
          }
        />
      </Section>
      <MoveDeckDialog deck={moving ? deck.name : null} decks={decks} onOpenChange={setMoving} onMoved={onMoved} />
      <Section title={t("decks.detail.exportSection")}>
        <Block
          stackAside
          title={t("decks.detail.exportPackTitle")}
          description={t("decks.detail.exportPackBody")}
          aside={
            <Button variant="outline" size="sm" className="gap-1.5" asChild>
              <a href={api.exportUrl({ deck: deck.name })} onClick={etudeDownload} download={`${deck.name.replace(/::/g, " - ").replace(/[/\\?%*:|"<>]/g, "")}.pack.json`}>
                <Download className="size-4" />{t("decks.detail.download")}
              </a>
            </Button>
          }
        />
      </Section>
      <Section title={t("decks.detail.dangerZone")} tone="danger">
        <Block
          stackAside
          title={deck.archived ? t("decks.detail.unarchiveTitle") : t("decks.detail.archiveTitle")}
          description={deck.archived ? t("decks.detail.unarchiveBody") : t("decks.detail.archiveBody")}
          aside={<Button variant="outline" size="sm" className="gap-1.5" disabled={deckActions.busy} onClick={() => deckActions.archive(deck.name, !deck.archived)}>{deck.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}{deck.archived ? t("decks.common.restore") : t("decks.common.archiveAction")}</Button>}
        />
        <Block
          stackAside
          title={t("decks.detail.deleteDeckTitle")}
          description={hasChildren ? t("decks.detail.deleteDeckWithSubdecksBody") : t("decks.detail.deleteDeckBody")}
          aside={
            <Button variant="outline" size="sm" className="gap-1.5 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={deckActions.busy} onClick={() => deckActions.requestDelete(deck.name)}>
              <Trash2 className="size-4" />{t("decks.common.delete")}
            </Button>
          }
        />
      </Section>
      {deckActions.deleteDialog}
    </div>
  );
}

/** Adaptive decks: per-skill levels, today's pace, and a placement offer before anything is learned. */
function AdaptiveSummary({ deck, hasNew }: { deck: string; hasNew: boolean }) {
  const { t, fmtNumber: fn, fmtPercent } = useI18n();
  const [summary, setSummary] = useState<LearnerSummary | null>(null);
  useEffect(() => {
    api.skills(deck).then(setSummary, () => setSummary(null));
  }, [deck]);
  if (!summary?.adaptive) return null;
  const answered = summary.skills.some((s) => s.answers > 0);
  const placed = summary.skills.some((s) => s.placement);
  const pct = (x: number | null) => (x == null ? "–" : fmtPercent(x, { maximumFractionDigits: 0 }));
  return (
    <div className="mt-5 flex flex-col gap-3">
      {!answered && !placed && hasNew && (
        <Section>
          <Block
            title={t("decks.detail.placementOfferTitle")}
            description={t("decks.detail.placementOfferBody")}
            aside={<Button size="sm" onClick={() => navigate(`/study?${new URLSearchParams({ deck, placement: String(Date.now()) })}`)}>{t("decks.detail.findMyLevel")}</Button>}
            stackAside
          />
        </Section>
      )}
      {(answered || placed) && (
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
          {summary.skills.map((s) => (
            <span key={s.skill} title={s.answers ? t("decks.detail.skillTooltip", { count: s.answers, n: fn(s.answers), pct: pct(s.success) }) : undefined}>
              <span className="text-foreground">{s.skill}</span> {s.level ? t("decks.detail.skillLevelStable", { level: s.level.tag.split("::").pop() ?? s.level.tag, pct: pct(s.level.progress) }) : pct(s.success)}
            </span>
          ))}
          {summary.known.items > 0 && (
            <span title={summary.known.assumed ? t("decks.detail.knownAssumedTooltip", { n: fn(summary.known.assumed) }) : undefined}>
              {rich(t("decks.detail.knownCount", { n: "\0" }), <span className="text-foreground">{fn(summary.known.items)}</span>)}
            </span>
          )}
          {summary.pace && (
            <span title={summary.pace.reason}>
              {rich(t("decks.detail.newTodayCount", { n: "\0" }), <span className="text-foreground">{fn(summary.pace.value)}</span>)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
