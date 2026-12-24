import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { defaultEditorialSkin, editorialSkinUrl, skinUrl } from "@/lib/deck-skins";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useEtudeSrc } from "@/lib/local-url";
import { prefersReducedMotion } from "@/lib/motion-presence";
import { DeckEtudimOverlay } from "@/components/deck-etudim-overlay";
import type { HomeDeckRow } from "@/lib/home";
import { cn } from "@/lib/utils";

function HomeDeckCarouselCard({
  deck,
  active,
  onPress,
}: {
  deck: HomeDeckRow;
  active: boolean;
  onPress(): void;
}) {
  const { t, fmtNumber } = useI18n();
  const customRaw = skinUrl(deck.skin);
  const customSrc = useEtudeSrc(customRaw);
  const fallback = editorialSkinUrl(deck.name);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  useEffect(() => {
    setFailedSrc(null);
  }, [customRaw]);
  const src = customSrc && failedSrc !== customSrc ? customSrc : fallback;
  const parentPath = deck.name.includes("::")
    ? deck.name.split("::").slice(0, -1).join(" · ")
    : null;
  const estMin = Math.max(1, Math.round(Math.max(1, deck.due) * 0.35));
  const dueLabel =
    deck.due > 0
      ? t("decks.common.countDue", { n: fmtNumber(deck.due) })
      : t("decks.common.nothingDue");
  return (
    <div
      data-s1-card=""
      className={cn("home-s1-card-wrap", active ? "is-active" : "is-side")}
    >
      <button
        type="button"
        className="home-s1-card"
        aria-pressed={active}
        aria-label={`${deck.leaf} · ${dueLabel}`}
        onClick={onPress}
      >
        {src && (
          <img
            src={src}
            alt=""
            draggable={false}
            onError={() => {
              if (customSrc && src === customSrc && fallback) setFailedSrc(customSrc);
            }}
          />
        )}
        <DeckEtudimOverlay
          deckName={deck.name}
          artSrc={src}
          skin={customSrc && failedSrc !== customSrc ? deck.skin : defaultEditorialSkin(deck.name)}
          variant="card"
          showFormula
        />
        <span className="home-s1-top-scrim" aria-hidden="true" />
        <span className="home-s1-bot-scrim" aria-hidden="true" />
        <span className="home-s1-head">
          <span className="home-s1-eyebrow">
            {t("decks.common.cardsCount", { count: deck.cards, n: fmtNumber(deck.cards) })}
          </span>
          <h3>{deck.leaf}</h3>
          {parentPath && <span className="home-s1-sub">{parentPath}</span>}
        </span>
        <span className="home-s1-foot">
          <span className="home-s1-due">{dueLabel}</span>
          <span>~{t("stats.duration.minutes", { count: estMin, n: fmtNumber(estMin) })}</span>
        </span>
      </button>
    </div>
  );
}

/** Monumental peeking S1 Deck Stack Carousel with editorial collector artwork and Inter eyebrow. */
export function HomeDeckCarousel({
  decks,
  activeIdx,
  onActiveChange,
  onOpenDeck,
  label,
}: {
  decks: HomeDeckRow[];
  activeIdx: number;
  onActiveChange(idx: number): void;
  onOpenDeck(deck: HomeDeckRow): void;
  label: string;
}) {
  const railRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const safeIdx = Math.min(Math.max(0, activeIdx), Math.max(0, decks.length - 1));
  const lastIdxRef = useRef(safeIdx);
  lastIdxRef.current = safeIdx;

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const scrollToIndex = (idx: number, instant = false) => {
    const rail = railRef.current;
    if (!rail || rail.childElementCount < 2) return;
    const left = (rail.scrollWidth - rail.clientWidth) * idx / (rail.childElementCount - 1);
    rail.scrollTo({ left, behavior: instant || prefersReducedMotion() ? "instant" : "smooth" });
  };

  // Restore the selected deck when the carousel is shown again after changing views.
  useLayoutEffect(() => {
    if (lastIdxRef.current) scrollToIndex(lastIdxRef.current, true);
  }, []);

  const handleScroll = () => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const rail = railRef.current;
      if (!rail) return;
      // The equal-width cards snap from the first to the last scroll position.
      const last = rail.childElementCount - 1;
      const range = rail.scrollWidth - rail.clientWidth;
      if (last < 1 || range <= 0) return;
      const best = Math.max(0, Math.min(last, Math.round(rail.scrollLeft * last / range)));
      if (best !== lastIdxRef.current) {
        lastIdxRef.current = best;
        haptic("selection");
        onActiveChange(best);
      }
    });
  };

  if (!decks.length) return null;

  return (
    <div className="home-s1-wrap">
      <div
        ref={railRef}
        className="home-s1-carousel"
        aria-label={label}
        data-no-swipe=""
        onScroll={handleScroll}
      >
        {decks.map((deck, idx) => (
          <HomeDeckCarouselCard
            key={deck.id}
            deck={deck}
            active={idx === safeIdx}
            onPress={() => {
              if (idx === safeIdx) onOpenDeck(deck);
              else scrollToIndex(idx);
            }}
          />
        ))}
      </div>
      {decks.length > 1 && (
        <div className="home-s1-dots" role="group" aria-label={label}>
          {decks.map((deck, idx) => (
            <button
              key={deck.id}
              type="button"
              aria-label={deck.name}
              aria-current={idx === safeIdx ? "true" : undefined}
              onClick={() => scrollToIndex(idx)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
