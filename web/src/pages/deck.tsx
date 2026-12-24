import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useScreenRefresh } from "@/lib/screen-refresh";
import { ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DeckOptions, type DeckFull } from "@/components/deck-options";
import { api, type DeckNode, type DeckSkinBundle, type Preset } from "@/lib/api";
import { SYNC_RECEIVED_EVENT } from "@/lib/sync";
import { useI18n } from "@/lib/i18n";
import { navigate, useLocation, useReplaceRoute } from "@/lib/router";
import { Breadcrumb, EmptyState } from "@/components/page";
import { childrenOf } from "@/components/move-deck";
import { usePhone } from "@/lib/phone";
import { setPhoneNavDir } from "@/lib/phone-nav";
import { trackEvent } from "@/lib/telemetry";
import { studyRemainingCounts } from "@/lib/study-counts";
import { enc } from "./deck/status";
import { TextSection } from "./deck/text-section";
import { DeckCards } from "./deck/cards";
import "./phone-decks-rework.css";
import { PhoneLoadError } from "@/components/phone-decks-sheets";
import { PhoneDeckLoading, PhoneDeckView } from "./deck/phone-view";
import "./decks-ui.css";
import { useDeckComposer } from "@/pages/deck-helpers";
import { Header } from "./deck/header";
import { DangerZone } from "./deck/manage";
import { DetailSkeleton, Subdecks } from "./deck/desktop-parts";

const LazyStatsPage = lazy(() => import("@/pages/stats").then((m) => ({ default: m.StatsPage })));

const DESKTOP_DECK_TABS: ["overview" | "cards" | "stats" | "options" | "manage", string][] = [
  ["overview", "decks.detail.tabOverview"],
  ["cards", "decks.detail.tabCards"],
  ["stats", "decks.common.stats"],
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

  // Unsaved description and instruction text, by deck and field. Tabs unmount their editors.
  const drafts = useRef(new Map<string, string>()).current;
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
    const onSync = () => void reload();
    window.addEventListener("focus", onFocus);
    window.addEventListener(SYNC_RECEIVED_EVENT, onSync);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(SYNC_RECEIVED_EVENT, onSync);
    };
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
    : <div className="dk-page dk-detail-shell"><div className="dk-canvas is-narrow">{composer}{body}</div></div>;
  if (error && !deck && phone) return page(
    <div className="px-5 pt-[calc(3.5rem+env(safe-area-inset-top))]">
      <PhoneLoadError title={t("decks.detail.openErrorTitle")} message={error} onRetry={() => { setError(null); void reload(); }}>
        <button type="button" className="pdr-btn" onClick={() => { setPhoneNavDir("pop"); navigate("/?library=1"); }}>{t("decks.detail.backToDecks")}</button>
      </PhoneLoadError>
    </div>,
  );
  if (error && !deck) return page(
    <EmptyState title={t("decks.detail.openErrorTitle")} action={<Button variant="outline" size="sm" onClick={() => navigate("/?library=1")}>{t("decks.detail.backToDecks")}</Button>}>{error}</EmptyState>,
  );
  if (!deck) return page(phone ? <PhoneDeckLoading /> : <DetailSkeleton compact={tab === "options"} label={t("decks.common.loading")} />);

  const parts = deck.name.split("::");
  const nodeCounts = studyRemainingCounts(node);
  const work = nodeCounts.total;
  const back = parts.length > 1 ? parts.slice(0, -1).join("::") : "";
  const breadcrumb = <Breadcrumb items={[{ label: deck.archived ? t("decks.common.archive") : t("decks.common.decks"), onClick: () => navigate(deck.archived ? "/?library=1&archive=1" : "/?library=1") }, ...parts.slice(0, -1).map((p, i) => ({ label: p, onClick: () => navigate(`/deck?name=${enc(parts.slice(0, i + 1).join("::"))}`) }))]} />;
  const updateSkin = (skin: string | null, skinBundle?: DeckSkinBundle | null) =>
    setDeck((d) => {
      if (!d) return d;
      const nextConfig = { ...d.config, skin };
      if (skinBundle) nextConfig.skinBundle = skinBundle;
      else delete nextConfig.skinBundle;
      return { ...d, config: nextConfig };
    });
  const empty = node?.cards === 0;
  const firstCard = empty && !deck.archived && (phone ? (
    <section className="pdr-state">
      <h2>{t("decks.detail.noCardsTitle")}</h2>
      <p>{t("deckEntry.start")}</p>
      <div className="pdr-state-actions">
        <button type="button" className="pdr-btn" onClick={() => start("paste")}>{t("deckEntry.paste")}</button>
      </div>
    </section>
  ) : (
    <section className="deck-entry">
      <h2>{t("deckEntry.start")}</h2>
      <div className="deck-entry-actions">
        <Button onClick={() => start()}><Plus />{t("deckEntry.first")}</Button>
        <Button variant="outline" onClick={() => start("paste")}>{t("deckEntry.paste")}</Button>
      </div>
    </section>
  ));
  const description = (
    <TextSection
      key={`${deck.id}:description`}
      drafts={drafts}
      draftKey={`${deck.id}:description`}
      title={t(phone ? "decks.detail.noteTitle" : "decks.detail.descriptionTitle")}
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
      deckNodes={allDecks}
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
                  drafts={drafts}
                  draftKey={`${source.id}:instructions`}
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
  const manageTab = phone ? (!overviewText && <div className="pt-3">{description}</div>) : (
    <div className="space-y-6">
      {!overviewText && description}
      <DangerZone deck={deck} decks={decks} hasChildren={children.length > 0} onMoved={(to) => navigate(`/deck?name=${enc(to)}&tab=manage`, { replace: true })} />
    </div>
  );
  const header = (
    <>
      <Header breadcrumb={breadcrumb} deck={deck} node={node} work={work} tags={tags} onSkinChange={updateSkin} compact={tab === "options"} onAdd={empty ? undefined : () => start()} subdecks={childrenOf(decks, deck.name).length} onChanged={reload} onRenamed={(to) => navigate(`/deck?name=${enc(to)}`, { replace: true })} />
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </>
  );

  if (phone)
    return (
      <PhoneDeckView
        key={deck.name}
        composer={composer}
        deck={deck}
        decks={decks}
        node={node}
        work={work}
        tags={tags}
        back={back}
        childrenDecks={children}
        tab={tab}
        switchTab={switchTab}
        reload={reload}
        onSkinChange={updateSkin}
        onAdd={deck.archived ? undefined : () => start()}
        firstCard={firstCard}
        overviewText={overviewText}
        cardsTab={cardsTab}
        optionsTab={optionsTab}
        manageTab={manageTab}
      />
    );

  return page(
    <>
      {header}
      <Tabs value={tab} onValueChange={switchTab} className="relative z-[1] mt-7">
        <TabsList className="dk-tabs">
          {DESKTOP_DECK_TABS.map(([id, key]) => <TabsTrigger key={id} value={id}>{t(key)}</TabsTrigger>)}
        </TabsList>

        <TabsContent value="overview" className="mt-6 flex flex-col gap-8">
          {firstCard}
          {children.length > 0 && <Subdecks parent={deck.name} decks={children} />}
          {overviewText}
        </TabsContent>

        <TabsContent value="cards" className="mt-6">
          {cardsTab}
        </TabsContent>

        <TabsContent value="stats" className="mt-6">
          <Suspense fallback={<DetailSkeleton compact label={t("decks.common.loading")} />}>
            <LazyStatsPage deck={deck.name} embedded />
          </Suspense>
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
