import { useLayoutEffect, useRef } from "react";
import { ChevronRight, CloudDownload, Loader2 } from "lucide-react";
import { ThemeMiniature } from "@/components/settings-theme-preview";
import { isOfficial } from "@/components/market-official";
import { editorialSkinUrl } from "@/lib/deck-skins";
import { api } from "@/lib/api";
import { money } from "@/lib/account";
import { haptic } from "@/lib/haptics";
import { canShowPurchases } from "@/lib/platform";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { HERO_FEATURED_KEY, isSoon, summaryOf } from "@/lib/market-helpers";
import { type PhoneMarketAnyItem, type PhoneMarketItem, firstSentence, itemMeta } from "./model.ts";
import { MarketCover, MarketSquircle } from "./art.tsx";

/** Compact App Store pill CTA button ("Get", "Open", "Update", "Try", price, or cloud download). */
function RowActionPill({
  it,
  busy,
  onAction,
  applePrice,
  tone = "surface",
}: {
  it: PhoneMarketAnyItem;
  busy: boolean;
  onAction: (e: React.MouseEvent) => void;
  applePrice?: string;
  tone?: "surface" | "frosted" | "primary" | "ivory";
}) {
  const { t } = useI18n();

  if (isSoon(it)) {
    return (
      <span className="inline-flex h-[30px] shrink-0 items-center rounded-full bg-foreground/[0.08] px-3 text-[12.5px] font-semibold text-muted-foreground">
        {t("market.soon.badge")}
      </span>
    );
  }

  let label: React.ReactNode = t("market.action.getIt");
  let iconOnly = false;

  if (it.paid) {
    const p = it.e;
    if (p.installed === "installed") label = t("market.action.open");
    else if (p.installed === "update") label = t("market.action.update");
    else if (p.owned) {
      iconOnly = true;
      label = <CloudDownload className="size-[22px]" strokeWidth={1.9} />;
    } else if (applePrice) {
      label = applePrice;
    } else if (canShowPurchases()) {
      label = money(p.price, p.currency);
    } else {
      label = t("market.action.details");
    }
  } else {
    const f = it.e;
    if (f.kind === "theme") {
      label = f.installed === "installed" ? t("market.action.open") : t("market.action.tryOn");
    } else if (f.installed === "installed") {
      label = t("market.action.open");
    } else if (f.installed === "update") {
      label = t("market.action.update");
    } else {
      label = t("market.action.getIt");
    }
  }

  if (iconOnly && tone === "surface") {
    return (
      <button
        type="button"
        aria-label={t("market.action.install")}
        disabled={busy}
        onClick={onAction}
        className="grid size-10 shrink-0 place-items-center rounded-full text-foreground transition-transform active:scale-90 disabled:opacity-50"
      >
        {busy ? <Loader2 className="size-5 animate-spin" /> : label}
      </button>
    );
  }

  if (tone === "ivory") {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={onAction}
        className="pmk-ivory-pill disabled:opacity-55"
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : label}
      </button>
    );
  }

  const cls =
    tone === "frosted"
      ? "bg-white/24 text-white backdrop-blur-md border border-white/22 active:bg-white/32"
      : tone === "primary"
        ? "pmk-pill-primary"
        : "pmk-pill-surface";

  return (
    <button type="button" disabled={busy} onClick={onAction} className={cn("pmk-compact-pill", cls)}>
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : label}
    </button>
  );
}

/** One Market list row: clean 48px rounded square icon + title, structured metadata, quiet Official text & right pill CTA. */
export function AppStoreRow({
  it,
  busy,
  applePrice,
  onOpen,
  onQuickAction,
  divider,
}: {
  it: PhoneMarketAnyItem;
  busy: boolean;
  applePrice?: string;
  onOpen(): void;
  onQuickAction(): void;
  divider: boolean;
}) {
  const { t } = useI18n();
  const showOfficial = !isSoon(it) && (it.paid ? isOfficial(it.e.author, it.e.soldBy) : it.e.kind !== "theme" && isOfficial(it.e.author));
  const subtitle = isSoon(it)
    ? itemMeta(it) || it.e.tagline
    : itemMeta(it);

  return (
    <div
      role="link"
      tabIndex={0}
      onClick={() => {
        haptic("light");
        onOpen();
      }}
      onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onOpen()}
      className="pmk-row group"
      data-phone-market-row={it.key}
    >
      <MarketSquircle it={it} size={48} />
      <div className={cn("flex min-w-0 flex-1 items-center gap-3 py-1", divider && "border-b border-[var(--pmk-rule)] pb-3.5 -mb-2.5")}>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15.5px] leading-snug font-semibold tracking-[-0.015em] text-foreground">
            {it.e.name}
          </div>
          <p className="mt-0.5 truncate text-[13px] leading-snug text-muted-foreground">{subtitle}</p>
          {showOfficial && (
            <p className="mt-0.5 text-[11.5px] leading-tight font-medium text-muted-foreground/75">
              {t("market.phone.official")}
            </p>
          )}
        </div>
        <RowActionPill
          it={it}
          busy={busy}
          applePrice={applePrice}
          onAction={(e) => {
            e.stopPropagation();
            haptic("medium");
            onQuickAction();
          }}
        />
      </div>
    </div>
  );
}

/** Clean full-width vertical section list aligned to the 16px page margin (zero cropped half-icons at right bezel). */
export function AppStoreShelf({
  title,
  items,
  busyKeys,
  applePrices,
  onSeeAll,
  onOpen,
  onQuickAction,
}: {
  title: string;
  items: PhoneMarketAnyItem[];
  busyKeys: ReadonlySet<string>;
  applePrices?: Record<string, string>;
  onSeeAll?(): void;
  onOpen(it: PhoneMarketAnyItem): void;
  onQuickAction(it: PhoneMarketAnyItem): void;
}) {
  const { t } = useI18n();
  if (!items.length) return null;
  const visible = onSeeAll ? items.slice(0, 5) : items;

  return (
    <section className="mb-7 px-5">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        {onSeeAll ? (
          <button
            type="button"
            onClick={() => {
              haptic("light");
              onSeeAll();
            }}
            className="inline-flex items-center gap-1 text-left text-[20px] leading-tight font-bold tracking-[-0.025em] text-foreground active:opacity-70"
          >
            <span>{title}</span>
            <ChevronRight className="size-4.5 text-muted-foreground" strokeWidth={2.4} />
          </button>
        ) : (
          <h2 className="text-[20px] leading-tight font-bold tracking-[-0.025em] text-foreground">{title}</h2>
        )}
        {onSeeAll && items.length > visible.length && (
          <button
            type="button"
            onClick={() => {
              haptic("light");
              onSeeAll();
            }}
            className="text-[13px] font-medium text-muted-foreground active:opacity-70"
          >
            {t("market.action.seeAll")}
          </button>
        )}
      </div>

      <div>
        {visible.map((it, ri) => (
          <AppStoreRow
            key={it.key}
            it={it}
            busy={busyKeys.has(it.key)}
            applePrice={it.paid ? applePrices?.[it.e.listing] : undefined}
            onOpen={() => onOpen(it)}
            onQuickAction={() => onQuickAction(it)}
            divider={ri < visible.length - 1}
          />
        ))}
      </div>
    </section>
  );
}

/** Tall Peeking Featured Editorial Carousel: spacious 376px poster cards with top-left title over gentle scrim + bottom-right ivory CTA. */
export function PhoneFeaturedCarousel({
  items,
  busyKeys,
  applePrices,
  onOpen,
  onQuickAction,
}: {
  items: PhoneMarketItem[];
  busyKeys: ReadonlySet<string>;
  applePrices?: Record<string, string>;
  onOpen(it: PhoneMarketItem): void;
  onQuickAction(it: PhoneMarketItem): void;
}) {
  const { t } = useI18n();
  const rail = useRef<HTMLDivElement>(null);
  const touched = useRef(false);
  const lead = items[0]?.key;
  // Paid decks arrive after the free ones and go first; scroll snapping would hold on to the poster it had, off to the side.
  useLayoutEffect(() => {
    if (rail.current && !touched.current) rail.current.scrollLeft = 0;
  }, [lead]);
  if (!items.length) return null;

  return (
    <section className="mb-7" aria-label={t("market.featured.title")} data-phone-featured>
      <div className="mb-2.5 px-5">
        <h2 className="text-[21px] leading-tight font-bold tracking-[-0.025em] text-foreground">
          {t("market.featured.title")}
        </h2>
      </div>
      <div
        ref={rail}
        className="pmk-featured-rail"
        onPointerDown={() => {
          touched.current = true;
        }}
      >
        {items.map((it) => {
          const e = it.e;
          const kicker = it.paid
            ? !it.e.owned
              ? t("market.hero.newPaidDeck")
              : t("market.shelf.yourDecksTitle")
            : t(HERO_FEATURED_KEY[it.e.kind]);
          const subtitle = itemMeta(it) || firstSentence(e.description, 56);
          const fallbackArt = editorialSkinUrl(it.key);

          return (
            <div
              key={it.key}
              role="link"
              tabIndex={0}
              onClick={() => {
                haptic("light");
                onOpen(it);
              }}
              onKeyDown={(ev) => ev.key === "Enter" && ev.target === ev.currentTarget && onOpen(it)}
              className={cn("pmk-feature-slide", items.length === 1 && "is-single")}
              data-phone-hero={it.key}
            >
              {it.paid ? (
                it.e.cover ? (
                  <MarketCover src={it.e.cover} own={false} className="pmk-feature-art" />
                ) : fallbackArt ? (
                  <img src={fallbackArt} alt="" className="pmk-feature-art" />
                ) : null
              ) : it.e.kind === "theme" ? (
                <div className="pmk-feature-art">
                  <ThemeMiniature theme={summaryOf(it.e).theme} />
                </div>
              ) : it.e.cover ? (
                <MarketCover src={api.marketCoverUrl(it.e.kind, it.e.id)} className="pmk-feature-art" />
              ) : fallbackArt ? (
                <img src={fallbackArt} alt="" className="pmk-feature-art" />
              ) : null}

              <span className="pmk-feature-scrim" aria-hidden="true" />

              <div className="pmk-feature-copy">
                <span className="pmk-feature-kicker">{kicker}</span>
                <strong className="pmk-feature-title">{e.name}</strong>
                <small className="pmk-feature-sub">{subtitle}</small>
              </div>

              <div className="pmk-feature-cta">
                <RowActionPill
                  it={it}
                  busy={busyKeys.has(it.key)}
                  applePrice={it.paid ? applePrices?.[it.e.listing] : undefined}
                  tone="ivory"
                  onAction={(ev) => {
                    ev.stopPropagation();
                    haptic("medium");
                    onQuickAction(it);
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
