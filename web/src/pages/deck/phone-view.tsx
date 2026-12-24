import { useEffect, useRef, useState } from "react";
import { ArchiveRestore, BarChart3, Check, ChevronLeft, ChevronRight, Eye, FastForward, ImagePlus, Library, MoreHorizontal, Pencil, Play, Plus, SlidersHorizontal, Smile, X } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { DeckFull } from "@/components/deck-options";
import { api, type DeckNode } from "@/lib/api";
import { SkinDialog } from "@/components/deck-skin";
import { DeckEtudimOverlay, type CoverScrimMetrics } from "@/components/deck-etudim-overlay";
import { editorialSkinUrl, getPhoneDeckHeaderStyle, pickBundleUrl, resolveDeckCover, resolveDeckSkin, resolveSkinBundle, type DeckSkinBundle, type PhoneDeckHeaderStyle } from "@/lib/deck-skins";
import { useEtudeSrc } from "@/lib/local-url";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { ChangeIconDialog } from "@/components/deck-icon";
import { childrenOf, leafOf, parentOf } from "@/components/move-deck";
import { ActionSheet, Mark } from "@/components/phone-shell";
import { PhoneListSkeleton } from "@/components/phone-decks-sheets";
import { useDeckActions } from "@/components/deck-actions";
import { haptic } from "@/lib/haptics";
import { openPhoneAskPopup, setPhoneNavDir, takePhoneNavDir } from "@/lib/phone-nav";
import { studyRemainingCounts } from "@/lib/study-counts";
import { AdaptiveSummary, Countdown, enc, relativeShort } from "./status";
import { PhoneCustomStudySheet } from "./custom-study";
import { PhoneManage } from "./manage";

const DECK_TABS: ["overview" | "cards" | "options" | "manage", string][] = [
  ["overview", "decks.detail.tabOverview"],
  ["cards", "decks.detail.tabCards"],
  ["options", "decks.common.options"],
  ["manage", "decks.detail.tabManage"],
];

/** The deck page before its deck arrives, in whichever header style the user picked. */
export function PhoneDeckLoading() {
  const { t } = useI18n();
  const stack = getPhoneDeckHeaderStyle() === "aura-stack";
  const line = "m-shimmer rounded-[var(--et-r-micro)]";
  return (
    <div className="m-reveal" role="status" aria-label={t("decks.common.loading")}>
      <div className={cn("pdr-deck-loading", stack && "is-stack")}>
        <span className="m-shimmer pdr-deck-loading-art" />
        <span className={cn(line, "h-4 w-40")} />
        <span className="m-shimmer h-[46px] w-full rounded-full" />
      </div>
      <div className="mx-5 mt-6 flex gap-6 border-b border-[var(--phone-rule)] pb-3.5">
        {[66, 44, 56, 54].map((width) => <span key={width} className={cn(line, "h-4")} style={{ width }} />)}
      </div>
      <div className="px-5"><PhoneListSkeleton rows={3} label={t("decks.common.loading")} /></div>
    </div>
  );
}

/** Phone Deck Detail: H1 (Tall Full-Bleed Poster Top — default) and H2 (Adaptive Top Aura + Large Card Stack)
 *  with dynamic scroll-activated silky header fade, borderless top chrome, and live header-style switching. */
export function PhoneDeckView({
  composer,
  deck,
  decks,
  node,
  work,
  tags,
  back,
  childrenDecks,
  tab,
  switchTab,
  reload,
  onSkinChange,
  onAdd,
  firstCard,
  overviewText,
  cardsTab,
  optionsTab,
  manageTab,
}: {
  /** The new-card editor and the receipt it leaves behind. */
  composer: React.ReactNode;
  deck: DeckFull;
  decks: DeckNode[];
  node?: DeckNode;
  work: number;
  tags: string[];
  back: string;
  childrenDecks: DeckNode[];
  tab: string;
  switchTab(t: string): void;
  reload(): void;
  onSkinChange(skin: string | null, skinBundle?: DeckSkinBundle | null): void;
  onAdd?(): void;
  firstCard: React.ReactNode;
  overviewText: React.ReactNode;
  cardsTab: React.ReactNode;
  optionsTab: React.ReactNode;
  manageTab: React.ReactNode;
}) {
  const { t, fmtNumber: fn } = useI18n();
  const [navDir] = useState(() => takePhoneNavDir());
  const [headerStyle, setHeaderStyle] = useState<PhoneDeckHeaderStyle>(() => getPhoneDeckHeaderStyle());
  const [heroScrolled, setHeroScrolled] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [customStudyOpen, setCustomStudyOpen] = useState(false);
  const [skinOpen, setSkinOpen] = useState(false);
  const [iconOpen, setIconOpen] = useState(false);
  const [failedSkin, setFailedSkin] = useState<string>();
  const [coverMetrics, setCoverMetrics] = useState<CoverScrimMetrics | null>(null);
  const [editing, setEditing] = useState(() => new URLSearchParams(location.search).has("rename"));
  const navRef = useRef<HTMLElement>(null);
  const titleBlockRef = useRef<HTMLDivElement>(null);
  const deckActions = useDeckActions(reload);

  useEffect(() => {
    const p = new URLSearchParams(location.search);
    if (p.has("rename")) {
      p.delete("rename");
      history.replaceState(null, "", `/deck?${p}`);
    }
  }, []);

  useEffect(() => {
    const onStyle = (e: Event) => {
      const detail = (e as CustomEvent<PhoneDeckHeaderStyle>).detail;
      if (detail === "full-bleed" || detail === "aura-stack") setHeaderStyle(detail);
      else setHeaderStyle(getPhoneDeckHeaderStyle());
    };
    const onStorage = () => setHeaderStyle(getPhoneDeckHeaderStyle());
    window.addEventListener("etude:phone-deck-header-style", onStyle);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("etude:phone-deck-header-style", onStyle);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  useEffect(() => {
    const titleEl = titleBlockRef.current;
    if (!titleEl) return;
    const sync = () => {
      const navBottom = navRef.current?.getBoundingClientRect().bottom ?? 56;
      // Turn the bar solid as the title starts to slide under it, never with the two overlapping.
      setHeroScrolled(titleEl.getBoundingClientRect().top <= navBottom - 6);
    };
    sync();
    window.addEventListener("scroll", sync, { passive: true, capture: true });
    return () => window.removeEventListener("scroll", sync, { capture: true });
  }, [headerStyle, deck.name, editing]);

  const leaf = leafOf(deck.name);
  const parent = parentOf(deck.name);
  const [text, setText] = useState(leaf);
  useEffect(() => setText(leaf), [leaf]);

  const rename = async () => {
    const trimmed = text.trim();
    if (!trimmed || trimmed === leaf) return setEditing(false);
    const to = trimmed.includes("::") ? trimmed : parent ? `${parent}::${trimmed}` : trimmed;
    try {
      const d = await api.updateDeck(deck.name, { name: to });
      toast.success(t("decks.detail.renamedToast", { name: d.name.split("::").pop() ?? d.name }));
      setEditing(false);
      navigate(`/deck?name=${enc(d.name)}`, { replace: true });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const phoneBundle = resolveSkinBundle({ skin: deck.config.skin, skinBundle: deck.config.skinBundle });
  const customSkinSrc = useEtudeSrc(pickBundleUrl(phoneBundle.slots, "card"));
  const fallbackCover = useEtudeSrc(resolveDeckCover(deck.name, decks, "card"));
  useEffect(() => {
    setFailedSkin(undefined);
  }, [deck.config.skin, deck.config.skinBundle, deck.name]);
  const effectiveSkin =
    customSkinSrc && customSkinSrc !== failedSkin
      ? deck.config.skin
      : resolveDeckSkin(deck.name, decks);
  const coverSrc =
    (customSkinSrc && customSkinSrc !== failedSkin ? customSkinSrc : undefined) ||
    fallbackCover ||
    editorialSkinUrl(deck.name);
  const brightHeroScrim = coverMetrics && coverMetrics.topBoost > 0.12
    ? `linear-gradient(180deg, rgb(${coverMetrics.scrimRgb.join(" ")} / ${(coverMetrics.topBoost * 0.34).toFixed(3)}) 0%, rgb(${coverMetrics.scrimRgb.join(" ")} / ${(coverMetrics.topBoost * 0.16).toFixed(3)}) 45%, transparent 100%)`
    : undefined;

  const subdecks = childrenOf(decks, deck.name).length;
  const watch = deck.resolved.mode === "watch";
  const deadline = deck.resolved.deadline && new Date(deck.resolved.deadline) > new Date() ? deck.resolved.deadline : null;
  const cardCount = node?.cards ?? 0;
  const nodeCounts = studyRemainingCounts(node);
  const eyebrowText = deck.archived
    ? `${t("decks.detail.archivedBadge")} · ${t("decks.common.cardsCount", { count: cardCount, n: fn(cardCount) })}`
    : watch
    ? `${t("decks.common.tour")} · ${t("decks.common.cardsCount", { count: cardCount, n: fn(cardCount) })}`
    : t("decks.common.cardsCount", { count: cardCount, n: fn(cardCount) });
  const subParts = [
    ...(subdecks > 0 ? [t("decks.common.subdecksCount", { count: subdecks, n: fn(subdecks) })] : []),
    ...(node?.doneToday ? [t("decks.detail.doneTodayPart", { n: fn(node.doneToday) })] : []),
  ].join(" · ");
  const backLabel = deck.archived ? t("decks.common.archive") : back ? leafOf(back) : t("decks.common.decks");

  const countsRow = !watch && !deck.archived && node ? (
    <div className="pdr-marks">
      <span className="pdr-marks-item">
        <span className="text-new"><Mark kind="new" /></span>
        <b>{fn(nodeCounts.new)}</b>
        <span>{t("decks.common.stateNew")}</span>
      </span>
      <span className="pdr-marks-item">
        <span className="text-learn"><Mark kind="learn" /></span>
        <b>{fn(nodeCounts.learning)}</b>
        <span>{t("decks.common.stateLearning")}</span>
      </span>
      <span className="pdr-marks-item">
        <span className="text-review"><Mark kind="due" /></span>
        <b>{fn(nodeCounts.review)}</b>
        <span>{t("decks.common.stateDue")}</span>
      </span>
    </div>
  ) : null;

  const actionsRow = (
    <div className="pdr-deck-actions">
      {deck.archived ? (
        <button
          type="button"
          disabled={deckActions.busy}
          onClick={() => {
            haptic("medium");
            void deckActions.archive(deck.name, false);
          }}
          className="pdr-mono-cta"
        >
          <ArchiveRestore className="size-4" />
          <span>{t("decks.phone.restoreDeck")}</span>
        </button>
      ) : watch ? (
        <button
          type="button"
          disabled={!node?.cards}
          onClick={() => {
            haptic("medium");
            navigate(`/watch?deck=${enc(deck.name)}`);
          }}
          className="pdr-mono-cta"
        >
          <Eye className="size-4" />
          <span>{t("decks.common.watch")}</span>
        </button>
      ) : (
        <>
          {node?.cards === 0 && onAdd ? (
            <button
              type="button"
              onClick={() => {
                haptic("medium");
                onAdd();
              }}
              className="pdr-mono-cta"
            >
              <span>{t("deckEntry.first")}</span>
            </button>
          ) : work || !node?.cards ? (
            <button
              type="button"
              disabled={!work}
              onClick={() => {
                haptic("medium");
                navigate(`/study?deck=${enc(deck.name)}`);
              }}
              className="pdr-mono-cta"
            >
              <Play className="size-4 fill-current" />
              <span>{work ? t("decks.detail.studyCount", { n: fn(work) }) : t("decks.common.practice")}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                haptic("medium");
                navigate(`/study?deck=${enc(deck.name)}&ahead=1`);
              }}
              className="pdr-mono-cta"
            >
              <FastForward className="size-4" />
              <span>{t("decks.common.practiceAhead")}</span>
            </button>
          )}
          {onAdd && (
            <button
              type="button"
              className="pdr-circle-btn"
              aria-label={t("decks.detail.addCard")}
              onClick={() => {
                haptic("light");
                onAdd();
              }}
            >
              <Plus className="size-[19px]" strokeWidth={2} />
            </button>
          )}
        </>
      )}
    </div>
  );

  return (
    <div
      className={cn(
        "pdr-deck-root",
        headerStyle === "full-bleed" ? "is-detail-h1" : "is-detail-h2",
        (heroScrolled || editing) && "hero-scrolled",
        navDir === "push" ? "m-nav-push" : navDir === "pop" ? "m-nav-pop" : "m-reveal",
      )}
    >
      <nav ref={navRef} className="pdr-deck-nav" aria-label={leaf}>
        <button
          type="button"
          className="pdr-deck-nav-btn pdr-deck-back"
          data-phone-back=""
          aria-label={t("shell.phone.backToAria", { label: backLabel })}
          onClick={() => {
            haptic("light");
            setPhoneNavDir("pop");
            navigate(deck.archived ? "/?library=1&archive=1" : back ? `/deck?name=${enc(back)}` : "/?library=1");
          }}
        >
          <ChevronLeft className="size-[22px] shrink-0" strokeWidth={2} />
          <span>{backLabel}</span>
        </button>

        <div className="pdr-deck-nav-title" aria-hidden={!heroScrolled}>
          <span>{leaf}</span>
        </div>

        <div className="pdr-deck-nav-right">
          <button
            type="button"
            className="pdr-deck-nav-btn"
            aria-label={t("shell.nav.agents")}
            onClick={() => {
              haptic("light");
              openPhoneAskPopup();
            }}
          >
            <svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M0 11.6 3.7 8.4 5.3 9.1 8.3 14.5 14.4 3 14.94 11.3 8.5 14.5 6.05 19.1 3.8 10.7Z M6.45 21 9.15 15.7 14.7 21Z M10 15 24 8.3 15.95 18.8 22 14.1 16 21Z" />
            </svg>
          </button>
          <button
            type="button"
            className="pdr-deck-nav-btn"
            aria-label={t("decks.common.options")}
            onClick={() => {
              haptic("light");
              setMoreOpen(true);
            }}
          >
            <MoreHorizontal className="size-[21px]" strokeWidth={2.2} />
          </button>
        </div>
      </nav>

      <SkinDialog
        deck={deck.name}
        skin={deck.config.skin}
        skinBundle={deck.config.skinBundle}
        open={skinOpen}
        onOpenChange={setSkinOpen}
        onSaved={(value, nextBundle) => {
          setFailedSkin(undefined);
          onSkinChange(value, nextBundle);
        }}
      />
      <ChangeIconDialog deck={deck.name} icon={deck.icon ?? null} counts={node} open={iconOpen} onOpenChange={setIconOpen} onSaved={reload} />

      {editing ? (
        <header className="px-5 pt-[calc(6.25rem+env(safe-area-inset-top))] pb-4">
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
              className="h-11 rounded-[var(--et-r-control)] bg-card px-4 text-[18px] font-semibold tracking-tight"
            />
            <button
              type="button"
              onClick={rename}
              aria-label={t("decks.detail.saveNameAria")}
              className="flex size-11 shrink-0 items-center justify-center rounded-full bg-foreground text-background active:scale-95"
            >
              <Check className="size-4" strokeWidth={2.5} />
            </button>
            <button
              type="button"
              onClick={() => {
                setText(leaf);
                setEditing(false);
              }}
              aria-label={t("decks.common.cancel")}
              className="flex size-11 shrink-0 items-center justify-center rounded-full border border-[var(--et-hairline)] bg-card text-foreground active:scale-95"
            >
              <X className="size-4" />
            </button>
          </div>
        </header>
      ) : headerStyle === "aura-stack" ? (
        <section className="pdr-h2-stage" data-deck-header-style="aura-stack">
          {coverSrc && (
            <div className="pdr-h2-aura" aria-hidden="true">
              <img src={coverSrc} alt="" draggable={false} />
            </div>
          )}
          <div className="pdr-h2-stack-wrap">
            <button
              type="button"
              className="pdr-h2-card"
              aria-label={t("decks.skin.change")}
              onClick={() => {
                haptic("light");
                setSkinOpen(true);
              }}
            >
              {coverSrc && (
                <img
                  src={coverSrc}
                  alt=""
                  draggable={false}
                  onError={() => {
                    if (customSkinSrc) setFailedSkin(customSkinSrc);
                  }}
                />
              )}
              <DeckEtudimOverlay
                deckName={deck.name}
                artSrc={coverSrc}
                skin={effectiveSkin}
                variant="hero-card"
                showFormula={false}
                onMetrics={setCoverMetrics}
              />
              <span className="pdr-h2-card-scrim" aria-hidden="true" />
              {brightHeroScrim && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 z-[1] h-[140px]"
                  style={{ background: brightHeroScrim }}
                />
              )}
              <div ref={titleBlockRef} className="pdr-h2-card-head">
                <div className="pdr-hero-eyebrow">{eyebrowText}</div>
                <h1>{leaf}</h1>
                {subParts && <div className="pdr-h2-card-sub">{subParts}</div>}
              </div>
            </button>
          </div>
          <div className="relative z-2 flex w-full flex-col items-center gap-3.5">
            {countsRow}
            {actionsRow}
          </div>
        </section>
      ) : (
        <section className="pdr-h1-bleed" data-deck-header-style="full-bleed">
          <div className="pdr-h1-art" aria-hidden="true">
            {coverSrc && (
              <img
                src={coverSrc}
                alt=""
                draggable={false}
                onError={() => {
                  if (customSkinSrc) setFailedSkin(customSkinSrc);
                }}
              />
            )}
            <DeckEtudimOverlay
              deckName={deck.name}
              artSrc={coverSrc}
              skin={effectiveSkin}
              variant="hero-bleed"
              objectPosY={0.44}
              showFormula={false}
              onMetrics={setCoverMetrics}
            />
            {brightHeroScrim && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 z-[2] h-[220px]"
                style={{ background: brightHeroScrim }}
              />
            )}
          </div>
          <div ref={titleBlockRef} className="pdr-h1-top">
            <span className="pdr-hero-eyebrow">{eyebrowText}</span>
            <h1>{leaf}</h1>
            {subParts && <div className="pdr-h1-sub">{subParts}</div>}
          </div>
          <div className="pdr-h1-body">
            {countsRow}
            {actionsRow}
          </div>
        </section>
      )}

      {composer}
      <div className="px-5">
        {!deck.archived && !watch && !!node?.cards && node?.home && node.home !== "queue" && (
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                haptic("light");
                navigate(`/home?deck=${enc(deck.name)}`);
              }}
              className="pdr-btn is-wide"
            >
              <Library className="size-4 text-muted-foreground" />
              {t("decks.detail.openHome")}
            </button>
          </div>
        )}

        {!deck.archived && deadline && <Countdown deadline={deadline} margin={deck.resolved.deadlineMargin} />}
        {!deck.archived && !watch && (deck.resolved.adaptiveChallenge || deck.resolved.adaptivePace) && (
          <AdaptiveSummary deck={deck.name} hasNew={(node?.new ?? 0) > 0} />
        )}
        {!deck.archived && !watch && !work && node && node.cards > 0 && (
          <p className="mt-3 text-[13px] text-muted-foreground">
            {node.nextDue ? t("decks.detail.nothingDueNext", { when: relativeShort(node.nextDue) }) : t("decks.detail.nothingDueCustom")}
          </p>
        )}
      </div>

      <Tabs value={tab === "stats" ? "overview" : tab} onValueChange={switchTab} className="mt-3">
        <TabsList className="pdr-detail-tabs h-auto w-auto bg-transparent p-0">
          {DECK_TABS.map(([id, key]) => (
            <TabsTrigger key={id} value={id}>
              {t(key)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="overview" className="pdr-detail-panel m-tab-in mt-0 flex flex-col pb-4">
          {firstCard && <div className="px-5 pt-4">{firstCard}</div>}
          {childrenDecks.length > 0 && (
            <PhoneSubdecksList parent={deck.name} decks={childrenDecks} />
          )}
          {overviewText && <div className="px-5 pt-2">{overviewText}</div>}
          <div className="px-5 pt-4">
            <div className="pdr-deck-summary">
              <div>
                <strong>{fn(cardCount)}</strong>
                <span>{t("decks.detail.cardsLabel")}</span>
              </div>
              <div>
                <strong>{fn(node?.doneToday ?? 0)}</strong>
                <span>{t("decks.session.doneTodayAria")}</span>
              </div>
              <div>
                <strong>{fn(subdecks)}</strong>
                <span>{t("decks.detail.subdecks")}</span>
              </div>
            </div>
          </div>
        </TabsContent>
        <TabsContent value="cards" className="pdr-detail-panel m-tab-in mt-4 px-5">{cardsTab}</TabsContent>
        <TabsContent value="options" className="pdr-detail-panel m-tab-in mt-4 px-5">{optionsTab}</TabsContent>
        <TabsContent value="manage" className="pdr-detail-panel m-tab-in mt-1 px-5">
          <PhoneManage
            deck={deck}
            decks={decks}
            onSkin={() => setSkinOpen(true)}
            onRename={() => setEditing(true)}
          />
          {manageTab}
        </TabsContent>
      </Tabs>

      <ActionSheet
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        title={leaf}
        groups={[
          !deck.archived && !watch && node?.cards ? [{ label: t("decks.detail.customStudy"), icon: SlidersHorizontal, onClick: () => setCustomStudyOpen(true) }] : [],
          [
            { label: t("decks.skin.change"), icon: ImagePlus, onClick: () => setSkinOpen(true) },
            { label: t("decks.detail.renameDeckAria"), icon: Pencil, onClick: () => setEditing(true) },
            { label: t("decks.common.changeIcon"), icon: Smile, onClick: () => setIconOpen(true) },
            { label: t("decks.common.stats"), icon: BarChart3, onClick: () => navigate(`/stats?deck=${enc(deck.name)}`) },
          ],
        ]}
      />

      <PhoneCustomStudySheet
        open={customStudyOpen}
        onClose={() => setCustomStudyOpen(false)}
        deck={deck.name}
        tags={tags}
        adaptive={deck.resolved.adaptiveChallenge || deck.resolved.adaptivePace}
      />
    </div>
  );
}

function PhoneSubdecksList({ parent, decks }: { parent: string; decks: DeckNode[] }) {
  const { t, fmtNumber: fn } = useI18n();
  const direct = decks.filter((d) => parentOf(d.name) === parent);
  if (!direct.length) return null;
  return (
    <section className="px-5">
      <h2 className="pdr-overview-heading">{t("decks.detail.subdecks")}</h2>
      <div className="pdr-subdeck-list">
        {direct.map((d) => {
          const rem = studyRemainingCounts(d);
          const totalDue = rem.total;
          return (
            <button
              key={d.id}
              type="button"
              className="pdr-subdeck-row pdr-row-hl"
              onClick={() => {
                haptic("light");
                setPhoneNavDir("push");
                navigate(`/deck?name=${enc(d.name)}`);
              }}
            >
              <span className="pdr-subdeck-name">{leafOf(d.name)}</span>
              <span className="pdr-subdeck-right">
                {totalDue > 0 ? (
                  <span className="pdr-row-marks">
                    {rem.new > 0 && <span className="text-new"><Mark kind="new" /><b>{fn(rem.new)}</b></span>}
                    {rem.learning > 0 && <span className="text-learn"><Mark kind="learn" /><b>{fn(rem.learning)}</b></span>}
                    {rem.review > 0 && <span className="text-review"><Mark kind="due" /><b>{fn(rem.review)}</b></span>}
                  </span>
                ) : (
                  <Check className="size-4 text-muted-foreground" />
                )}
                <ChevronRight className="size-4 text-muted-foreground/65" />
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
