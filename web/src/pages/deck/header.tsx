import { useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, Eye, FastForward, ImagePlus, Library, Pencil, Play, Plus, Search, Smile, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DeckFull } from "@/components/deck-options";
import { api, type DeckNode } from "@/lib/api";
import { SkinCard, SkinDialog } from "@/components/deck-skin";
import { WinterSkinFx } from "@/components/winter-skin-fx";
import {
  classifyImageAspectRatio,
  getAnimatedSkinFx,
  resolveSkinBundle,
  skinUrl,
  type DeckSkinBundle,
  type DeckSkinSlot,
} from "@/lib/deck-skins";
import { useDeckCoverShape, useDeckDetailLayout } from "@/lib/deck-cover-shape";
import { useEtudeSrc } from "@/lib/local-url";
import { useI18n } from "@/lib/i18n";
import { navigate, useLocation, useReplaceRoute } from "@/lib/router";
import { cn } from "@/lib/utils";
import { DeckTally } from "@/pages/deck-helpers";
import { ChangeIconDialog, DeckIcon } from "@/components/deck-icon";
import { hasPicture } from "@/lib/deck-icons";
import { DeckMenu, useDeckActions } from "@/components/deck-actions";
import { AdaptiveSummary, Countdown, deckTerm, enc, relativeShort } from "./status";
import { CustomStudy } from "./custom-study";

export function Header({ deck, node, work, tags, breadcrumb, onSkinChange, onRenamed, onChanged, onAdd, compact, subdecks = 0 }: { deck: DeckFull; node?: DeckNode; work: number; tags: string[]; breadcrumb?: React.ReactNode; onSkinChange(skin: string | null, skinBundle?: DeckSkinBundle | null): void; onRenamed(to: string): void; onChanged(): void; onAdd?(): void; compact?: boolean; subdecks?: number }) {
  const { t, fmtNumber: fn } = useI18n();
  const [detailLayout, setDetailLayout] = useDeckDetailLayout();
  const [coverShape, setCoverShape] = useDeckCoverShape();
  const [iconOpen, setIconOpen] = useState(false);
  const [skinOpen, setSkinOpen] = useState(false);
  const [failed, setFailed] = useState<string>();
  const [inferredSlot, setInferredSlot] = useState<DeckSkinSlot | null>(null);
  const { params } = useLocation();
  const skin = deck.config.skin;
  const skinBundle = deck.config.skinBundle;
  const legacySingleMediaSrc = useEtudeSrc(skin && !skinBundle && skin.startsWith("media:") ? skinUrl(skin) : undefined);
  useEffect(() => {
    setInferredSlot(null);
    if (!legacySingleMediaSrc) return;
    let alive = true;
    const img = new Image();
    img.onload = () => {
      if (alive && img.naturalWidth && img.naturalHeight) {
        setInferredSlot(classifyImageAspectRatio(img.naturalWidth, img.naturalHeight));
      }
    };
    img.src = legacySingleMediaSrc;
    return () => { alive = false; };
  }, [legacySingleMediaSrc]);
  const isSubdeck = deck.name.includes("::");
  const resolvedBundle = resolveSkinBundle({
    skin,
    skinBundle,
    fallbackSeed: isSubdeck ? null : deck.name,
    inferredSingleSlot: inferredSlot,
  });
  const bannerSrc = useEtudeSrc(resolvedBundle.slots.banner);
  const cardSrc = useEtudeSrc(resolvedBundle.slots.card);
  const squareSrc = useEtudeSrc(resolvedBundle.slots.square);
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
  const dialogs = (
    <>
      <SkinDialog deck={deck.name} skin={skin} skinBundle={skinBundle} open={skinOpen} onOpenChange={setSkinOpen} onSaved={(value, nextBundle) => {
        setFailed(undefined);
        onSkinChange(value, nextBundle);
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

  const parentDeck = isSubdeck ? deck.name.split("::").slice(0, -1).join("::") : "";
  const liveBanner = bannerSrc && bannerSrc !== failed ? bannerSrc : null;
  const liveCard = cardSrc && cardSrc !== failed ? cardSrc : null;
  const liveSquare = squareSrc && squareSrc !== failed ? squareSrc : null;
  const livePlain = !liveBanner && !liveCard && !liveSquare;
  const availableLayouts: ("poster" | "card" | "split")[] = livePlain
    ? ["poster", "card", "split"]
    : [
        ...(liveBanner ? (["poster"] as const) : []),
        ...(liveCard || liveSquare ? (["card", "split"] as const) : []),
      ];
  const availableShapes: ("square" | "card")[] = [
    ...(liveSquare ? (["square"] as const) : []),
    ...(liveCard ? (["card"] as const) : []),
  ];
  const effectiveLayout = availableLayouts.includes(detailLayout) ? detailLayout : (availableLayouts[0] ?? "card");
  const effectiveShape = availableShapes.includes(coverShape) ? coverShape : (availableShapes[0] ?? "card");
  const posterMode = effectiveLayout === "poster" && !compact;
  const cardStackMode = effectiveLayout === "card" && !compact;
  const activeArtSrc = posterMode
    ? liveBanner
    : effectiveShape === "square"
      ? (liveSquare ?? liveCard)
      : (liveCard ?? liveSquare);
  const art = { src: activeArtSrc, skin: activeArtSrc ? resolvedBundle.skin : null };
  const topic = deck.description.split("\n").find((line) => line.trim())?.replace(/[*_`#>$]/g, "").trim();
  const tool = (label: string, icon: React.ReactNode, onClick: () => void) => (
    <button type="button" className="dk-tool" aria-label={label} title={label} onClick={onClick}>{icon}</button>
  );
  const posterFx = posterMode && art.src ? getAnimatedSkinFx(art.skin) : null;
  const primaryAction = deck.resolved.mode === "watch" ? (
    <Button title={t("decks.detail.watchTitle")} onClick={() => navigate(`/watch?deck=${enc(deck.name)}`)}><Eye />{t("decks.common.watch")}</Button>
  ) : work ? (
    <Button onClick={() => navigate(`/study?deck=${enc(deck.name)}`)}><Play className="size-3.5 fill-current" />{t("decks.detail.studyCount", { n: fn(work) })}</Button>
  ) : (
    <Button title={t("decks.detail.practiceAheadTitle")} onClick={() => navigate(`/study?deck=${enc(deck.name)}&ahead=1`)}><FastForward />{t("decks.common.practiceAhead")}</Button>
  );

  return (
    <header className={cn(
      "dk-detail-header",
      cardStackMode && "is-card-stack",
      posterMode && "is-poster",
      posterMode && !art.src && "is-plain",
    )}>
      {dialogs}
      {deckActions.deleteDialog}
      {posterMode && art.src && (
        <div className="dk-poster-art" aria-hidden>
          <img src={art.src} alt="" draggable={false} onError={() => { if (art.src) setFailed(art.src); }} />
          {posterFx && <WinterSkinFx skin={art.skin} mode="card" />}
        </div>
      )}
      {cardStackMode && art.src && (
        <div className="dk-stack-backdrop" aria-hidden>
          <img src={art.src} alt="" draggable={false} />
        </div>
      )}
      <div className="dk-topbar">
        <div className="dk-back">
          <button
            type="button"
            className="dk-back-btn"
            onClick={() => navigate(parentDeck ? `/deck?name=${enc(parentDeck)}` : deck.archived ? "/?library=1&archive=1" : "/?library=1")}
            aria-label={t("shell.phone.backToAria", { label: parentDeck ? parentDeck.split("::").pop()! : deck.archived ? t("decks.common.archive") : t("decks.common.decks") })}
            title={t("desktop.menu.back")}
          >
            <ChevronLeft className="size-4" strokeWidth={2} />
          </button>
          {breadcrumb}
        </div>
        <div className="dk-topbar-tools">
          {!compact && (
            <>
              {availableLayouts.length > 1 && (
                <div className="dk-seg dk-seg-sm" role="group" aria-label="Deck layout">
                  {availableLayouts.includes("poster") && (
                    <button type="button" aria-pressed={effectiveLayout === "poster"} onClick={() => setDetailLayout("poster")}>Poster</button>
                  )}
                  {availableLayouts.includes("card") && (
                    <button type="button" aria-pressed={effectiveLayout === "card"} onClick={() => setDetailLayout("card")}>Card</button>
                  )}
                  {availableLayouts.includes("split") && (
                    <button type="button" aria-pressed={effectiveLayout === "split"} onClick={() => setDetailLayout("split")}>Split</button>
                  )}
                </div>
              )}
              {!posterMode && availableShapes.length > 1 && (
                <div className="dk-seg dk-seg-sm" role="group" aria-label="Cover shape">
                  <button type="button" aria-pressed={effectiveShape === "square"} onClick={() => setCoverShape("square")}>1:1</button>
                  <button type="button" aria-pressed={effectiveShape === "card"} onClick={() => setCoverShape("card")}>3:4</button>
                </div>
              )}
            </>
          )}
          <button
            type="button"
            className="dk-btn dk-btn-sm"
            onClick={() => setSkinOpen(true)}
            aria-label={t(skin ? "decks.skin.change" : "decks.skin.add")}
            title={t(skin ? "decks.skin.change" : "decks.skin.add")}
          >
            <ImagePlus size={14} />{t("home.desktop.covers")}
          </button>
          {tool(t("decks.detail.renameDeckAria"), <Pencil size={16} />, () => setEditing(true))}
          {tool(t("decks.common.changeIcon"), <Smile size={16} />, () => setIconOpen(true))}
          <DeckMenu name={deck.name} archived={deck.archived} disabled={deckActions.busy}
            onArchive={() => deckActions.archive(deck.name, !deck.archived)} onDelete={() => deckActions.requestDelete(deck.name)}
            extra={[
              { icon: <Search />, label: t("decks.detail.browseCardsTitle"), onSelect: () => navigate(`/browse?q=${enc(deckTerm(deck.name))}`) },
            ]} />
        </div>
      </div>

      {posterMode ? (
        <div className={art.src ? "dk-poster-hero" : "dk-poster-hero is-plain"}>
          <div className="dk-poster-top">
            <div className="dk-eyebrow dk-poster-eyebrow">
              <span>{t("decks.common.cardsCount", { count: node?.cards ?? 0, n: fn(node?.cards ?? 0) })}</span>
              {subdecks > 0 && <span>{t("decks.common.subdecksCount", { count: subdecks, n: fn(subdecks) })}</span>}
              {!!node?.doneToday && <span>{t("decks.detail.doneTodayPart", { n: fn(node.doneToday) })}</span>}
              {deck.archived && <span>{t("decks.detail.archivedBadge")}</span>}
            </div>
            {editing ? (
              <div className="dk-poster-rename">{nameField}</div>
            ) : (
              <h1 className="dk-poster-title">
                {hasPicture(deck.icon) && <DeckIcon icon={deck.icon} size={40} />}
                <span className="min-w-0">{leaf}</span>
              </h1>
            )}
            {topic && <p className="dk-poster-topic">{topic}</p>}
          </div>
          <div className="dk-poster-bottom">
            {!!node?.cards && <DeckTally d={node} labels />}
            {!!node?.cards && !deck.archived && (
              <div className="dk-hero-actions is-poster-cta">
                {primaryAction}
                {node.home && node.home !== "queue" && deck.resolved.mode !== "watch" && (
                  <Button variant="ghost" onClick={() => navigate(`/home?deck=${enc(deck.name)}`)}><Library />{t("decks.detail.openHome")}</Button>
                )}
                {onAdd && <Button variant="ghost" onClick={onAdd}><Plus />{t("decks.detail.addCards")}</Button>}
                {deck.resolved.mode !== "watch" && <CustomStudy deck={deck.name} tags={tags} adaptive={deck.resolved.adaptiveChallenge || deck.resolved.adaptivePace} />}
              </div>
            )}
          </div>
        </div>
      ) : cardStackMode ? (
        <div className="dk-stack-hero" data-shape={effectiveShape}>
          <div className="dk-stack-deck" role="button" tabIndex={0} onClick={() => setSkinOpen(true)}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSkinOpen(true); } }}
            title={t(skin ? "decks.skin.change" : "decks.skin.add")}>
            <span className="dk-stack-back" aria-hidden />
            <div className={art.src ? "dk-stack-face" : "dk-stack-face is-plain"}>
              {art.src && <SkinCard src={art.src} skin={art.skin} onClick={() => setSkinOpen(true)} onError={() => { if (art.src) setFailed(art.src); }} />}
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
            <div className="dk-stack-cta">
              <div className="dk-hero-actions is-centered">
                {primaryAction}
              </div>
              {(onAdd || (node.home && node.home !== "queue" && deck.resolved.mode !== "watch") || deck.resolved.mode !== "watch") && (
                <div className="dk-stack-secondary">
                  {onAdd && (
                    <button type="button" className="dk-stack-link" onClick={onAdd}>
                      <Plus size={14} aria-hidden />{t("decks.detail.addCards")}
                    </button>
                  )}
                  {node.home && node.home !== "queue" && deck.resolved.mode !== "watch" && (
                    <button type="button" className="dk-stack-link" onClick={() => navigate(`/home?deck=${enc(deck.name)}`)}>
                      <Library size={14} aria-hidden />{t("decks.detail.openHome")}
                    </button>
                  )}
                  {deck.resolved.mode !== "watch" && (
                    <CustomStudy deck={deck.name} tags={tags} quiet adaptive={deck.resolved.adaptiveChallenge || deck.resolved.adaptivePace} />
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className={art.src ? "dk-hero" : "dk-hero is-text-only"} data-compact={compact || undefined} data-shape={effectiveShape}>
          {art.src && (
            <div className="dk-hero-art">
              <div className="dk-aura" aria-hidden><img src={art.src} alt="" draggable={false} /></div>
              <SkinCard src={art.src} skin={art.skin} onClick={() => setSkinOpen(true)} onError={() => { if (art.src) setFailed(art.src); }} />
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
                  <Button variant="ghost" onClick={() => navigate(`/home?deck=${enc(deck.name)}`)}><Library />{t("decks.detail.openHome")}</Button>
                )}
                {onAdd && !compact && <Button variant="ghost" onClick={onAdd}><Plus />{t("decks.detail.addCards")}</Button>}
                {deck.resolved.mode !== "watch" && <CustomStudy deck={deck.name} tags={tags} adaptive={deck.resolved.adaptiveChallenge || deck.resolved.adaptivePace} />}
              </div>
            )}
          </div>
        </div>
      )}
      <div className="relative z-[1]">{notices}</div>
    </header>
  );
}
