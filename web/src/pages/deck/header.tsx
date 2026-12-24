import { useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, Eye, FastForward, ImagePlus, Library, Pencil, Play, Plus, Search, Smile, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DeckFull } from "@/components/deck-options";
import { api, type DeckNode } from "@/lib/api";
import { SkinCard, SkinDialog } from "@/components/deck-skin";
import { WinterSkinFx } from "@/components/winter-skin-fx";
import { defaultEditorialSkin, getAnimatedSkinFx, skinUrl } from "@/lib/deck-skins";
import { useDeckCoverShape, useDeckDetailLayout } from "@/lib/deck-cover-shape";
import { useEtudeSrc } from "@/lib/local-url";
import { useI18n } from "@/lib/i18n";
import { navigate, useLocation, useReplaceRoute } from "@/lib/router";
import { cn } from "@/lib/utils";
import { DeckArt, DeckTally } from "@/pages/deck-helpers";
import { ChangeIconDialog, DeckIcon } from "@/components/deck-icon";
import { hasPicture } from "@/lib/deck-icons";
import { DeckMenu, useDeckActions } from "@/components/deck-actions";
import { AdaptiveSummary, Countdown, enc, relativeShort } from "./status";
import { CustomStudy } from "./custom-study";

export function Header({ deck, node, work, tags, breadcrumb, onSkinChange, onRenamed, onChanged, onAdd, compact, subdecks = 0 }: { deck: DeckFull; node?: DeckNode; work: number; tags: string[]; breadcrumb?: React.ReactNode; onSkinChange(skin: string | null): void; onRenamed(to: string): void; onChanged(): void; onAdd?(): void; compact?: boolean; subdecks?: number }) {
  const { t, fmtNumber: fn } = useI18n();
  const [detailLayout, setDetailLayout] = useDeckDetailLayout();
  const [coverShape, setCoverShape] = useDeckCoverShape();
  const [iconOpen, setIconOpen] = useState(false);
  const [skinOpen, setSkinOpen] = useState(false);
  const [failed, setFailed] = useState<string>();
  const { params } = useLocation();
  const skin = deck.config.skin;
  const src = useEtudeSrc(skinUrl(skin));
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

  const isSubdeck = deck.name.includes("::");
  const parentDeck = isSubdeck ? deck.name.split("::").slice(0, -1).join("::") : "";
  const art = src && src !== failed
    ? { src, skin }
    : isSubdeck
      ? { src: null, skin: null }
      : { src: skinUrl(defaultEditorialSkin(deck.name)), skin: null };
  const topic = deck.description.split("\n").find((line) => line.trim())?.replace(/[*_`#>$]/g, "").trim();
  const tool = (label: string, icon: React.ReactNode, onClick: () => void) => (
    <button type="button" className="dk-tool" aria-label={label} title={label} onClick={onClick}>{icon}</button>
  );
  const posterMode = detailLayout === "poster" && !compact;
  const cardStackMode = detailLayout === "card" && !compact;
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
          <img src={art.src} alt="" draggable={false} onError={() => setFailed(art.src)} />
          {posterFx && <WinterSkinFx skin={art.skin} mode="card" />}
        </div>
      )}
      {cardStackMode && art.src && (
        <div className="dk-stack-backdrop" aria-hidden>
          <DeckArt skin={skin} name={deck.name} />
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
              <div className="dk-seg dk-seg-sm" role="group" aria-label="Deck layout">
                <button type="button" aria-pressed={detailLayout === "poster"} onClick={() => setDetailLayout("poster")}>Poster</button>
                <button type="button" aria-pressed={detailLayout === "card"} onClick={() => setDetailLayout("card")}>Card</button>
                <button type="button" aria-pressed={detailLayout === "split"} onClick={() => setDetailLayout("split")}>Split</button>
              </div>
              {!posterMode && (
                <div className="dk-seg dk-seg-sm" role="group" aria-label="Cover shape">
                  <button type="button" aria-pressed={coverShape === "square"} onClick={() => setCoverShape("square")}>1:1</button>
                  <button type="button" aria-pressed={coverShape === "card"} onClick={() => setCoverShape("card")}>3:4</button>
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
              { icon: <Search />, label: t("decks.detail.browseCardsTitle"), onSelect: () => navigate(`/browse?q=${enc(`deck:"${deck.name}"`)}`) },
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
