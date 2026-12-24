import countriesMarketCover from "@/assets/market-covers/countries-of-the-world.webp";
import periodicMarketCover from "@/assets/market-covers/periodic-table.webp";
import morseMarketCover from "@/assets/market-covers/morse-code-letters.webp";
import flippyMarketCover from "@/assets/market-covers/flippy-bit.webp";
import { artUrl } from "@/lib/deck-icons";
import { useI18n } from "@/lib/i18n";
import type { HomeSummary } from "@/lib/home";
import { cn } from "@/lib/utils";

const MARKET_ART_META: Record<"countries" | "periodic" | "morse" | "flippy", { art: string; cover: string; tint: string; titleKey: string; hookKey: string }> = {
  countries: { art: "flags", cover: countriesMarketCover, tint: "#3f74d8", titleKey: "home.market.deck.countries.title", hookKey: "home.market.deck.countries.hook" },
  periodic: { art: "elements", cover: periodicMarketCover, tint: "#8b5cf6", titleKey: "home.market.deck.periodic.title", hookKey: "home.market.deck.periodic.hook" },
  morse: { art: "morse", cover: morseMarketCover, tint: "#d98a3a", titleKey: "home.market.deck.morse.title", hookKey: "home.market.deck.morse.hook" },
  flippy: { art: "code", cover: flippyMarketCover, tint: "#c0569a", titleKey: "home.market.deck.flippy.title", hookKey: "home.market.deck.flippy.hook" },
};

/** Borderless cover shelf for the 4 verified 100% free Market decks (real bundled Market covers, zero iframes). */
export function HomeCoverShelf({
  decks,
  installingSlug,
  onSelect,
  columns = 4,
  mobile = false,
}: {
  decks: HomeSummary["discovery"]["freeMarketDecks"];
  installingSlug: string | null;
  onSelect(deck: HomeSummary["discovery"]["freeMarketDecks"][number]): void;
  columns?: 3 | 4;
  mobile?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div
      className={cn(mobile ? "home-p-shelf" : "home-shelf", !mobile && columns === 3 && "home-shelf-3")}
      data-no-swipe={mobile ? "" : undefined}
    >
      {decks.map((deck) => {
        const meta = MARKET_ART_META[deck.artKey];
        const title = t(meta.titleKey);
        const isInstalling = installingSlug === deck.slug;
        const src = deck.coverUrl || meta.cover || artUrl(meta.art);
        const statusLabel = isInstalling
          ? t("home.market.installing")
          : deck.installed
            ? t("home.market.open")
            : t("home.market.install");
        return (
          <button
            key={deck.slug}
            type="button"
            className="home-cover-item"
            disabled={isInstalling}
            onClick={() => onSelect(deck)}
            aria-label={`${title}: ${statusLabel}`}
          >
            <span className="home-cover is-market-art" style={{ "--tint": meta.tint } as React.CSSProperties}>
              {src && <img src={src} alt="" draggable={false} />}
            </span>
            <span className="home-cover-t">{title}</span>
            <span className="home-cover-s">
              {t("home.market.free")} · <b>{statusLabel}</b>
            </span>
          </button>
        );
      })}
    </div>
  );
}
