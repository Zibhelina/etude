// iOS 26 Apple App Store-inspired mobile Market & detail experience (phone-only, theme-driven).
// Keeps desktop Market 100% untouched while giving phones:
// - App Store Browse: large title, search, category pills, a peeking featured carousel and full-width rows
//   (48px icons, compact Get/Open)
// - App Store Detail: full-bleed hero artwork, floating Liquid Glass back/more chrome that folds into a
//   centered mini-icon + floating action button on scroll, 96px squircle header, scrollable hairline
//   metadata strip, snap-scrolling preview carousel, expandable description, ratings/votes, and full
//   App Store Information table + action links.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowDownUp,
  BadgeCheck,
  Blocks,
  Check,
  ChevronLeft,
  ChevronRight,
  CloudDownload,
  ExternalLink,
  Eye,
  EyeOff,
  Flag,
  GraduationCap,
  Hourglass,
  Layers,
  Link2,
  Loader2,
  MoreHorizontal,
  Palette,
  Puzzle,
  RefreshCw,
  Search,
  SearchX,
  Share,
  ShoppingBag,
  ThumbsUp,
  WifiOff,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ThemeMiniature } from "@/components/settings-theme-preview";
import { ActionSheet, PhoneAskButton, PhoneGlassButton, PhoneMenuButton, type SheetAction } from "@/components/phone-shell";
import { mediaForDevice } from "@/components/market-gallery";
import { niceDate, paragraphs, withSlot } from "@/components/market-detail";
import { approval, Comments, useEntryStats, Votes } from "@/components/market-social";
import { useBusyKeys } from "@/lib/use-busy-keys";
import { compact } from "@/lib/market-social";
import { isOfficial } from "@/components/market-official";
import { PhonePaidSampleCards, PhoneSampleCards } from "@/components/phone-market-samples";
import { editorialSkinUrl } from "@/lib/deck-skins";
import { api, type ComingSoonEntry, type MarketEntry, type MarketKind } from "@/lib/api";
import { account, bytes as formatBytes, money, openOutside, openOutsideAsync, type PaidEntry } from "@/lib/account";
import { appleDecks, buyDeck, restore, STOREKIT_EVENT, type AppleDeck } from "@/lib/storekit";
import { CONTACT_EMAIL, entryLink, reportMail } from "@/lib/contact";
import { openMail } from "@/lib/account";
import { applyTheme, type Theme } from "@/lib/theme";
import { EtudeImg, useEtudeSrc } from "@/lib/local-url";
import { haptic } from "@/lib/haptics";
import { navigate } from "@/lib/router";
import { canShowPurchases, isIOSApp, isNativeApp } from "@/lib/platform";
import { announceDataChange } from "@/lib/agent-events";
import { notifyPluginsChanged } from "@/lib/plugins";
import { fmtFixed, fmtNumber, t, useI18n } from "@/lib/i18n";
import { MARKET_SORTS, type MarketSort } from "../../../src/core/market-sort.ts";
import { cn } from "@/lib/utils";
import "./phone-market-rework.css";

export type PhoneMarketFilter = "all" | MarketKind;
export type PhoneMarketTab = "browse" | "library" | "selling";
export type PhoneMarketItem =
  | { paid: false; key: string; e: MarketEntry }
  | { paid: true; key: string; e: PaidEntry };
export type PhoneSoonItem = ComingSoonEntry & { author: string; installed: null };
export type PhoneMarketAnyItem = PhoneMarketItem | { paid: false; soon: true; key: string; e: PhoneSoonItem };

const isSoon = (it: PhoneMarketAnyItem): it is { paid: false; soon: true; key: string; e: PhoneSoonItem } => "soon" in it;
const s_ = (e: MarketEntry) => e.summary as any;
const kb = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${fmtFixed(b / 1e6, 1)} MB`);
const partsOf = (decks: string[] = []) => decks.filter((d) => d.includes("::")).map((d) => d.split("::").pop()!);

const KIND_KEY: Record<MarketKind, string> = {
  theme: "market.kind.theme",
  deck: "market.kind.deck",
  type: "market.kind.type",
  plugin: "market.kind.plugin",
  course: "market.kind.course",
};

const FILTER_KEY: Record<PhoneMarketFilter, string> = {
  all: "market.filter.all",
  deck: "market.filter.decks",
  course: "market.filter.courses",
  type: "market.filter.types",
  theme: "market.filter.themes",
  plugin: "market.filter.plugins",
};

const HERO_FEATURED_KEY: Record<MarketKind, string> = {
  theme: "market.hero.featured.theme",
  deck: "market.hero.featured.deck",
  type: "market.hero.featured.type",
  plugin: "market.hero.featured.plugin",
  course: "market.hero.featured.course",
};

const ALREADY_LATEST_KEY: Record<MarketKind, string> = {
  theme: "market.toast.alreadyLatest.theme",
  deck: "market.toast.alreadyLatest.deck",
  course: "market.toast.alreadyLatest.course",
  plugin: "market.toast.alreadyLatest.plugin",
  type: "market.toast.alreadyLatest.type",
};

const ABOUT_KEY: Record<MarketKind, string> = {
  theme: "market.detail.aboutTheme",
  deck: "market.detail.aboutDeck",
  type: "market.detail.aboutType",
  plugin: "market.detail.aboutPlugin",
  course: "market.detail.aboutCourse",
};

const KIND_ICON: Record<MarketKind, React.ComponentType<{ className?: string }>> = {
  theme: Palette,
  deck: Layers,
  type: Blocks,
  plugin: Puzzle,
  course: GraduationCap,
};

const GRADER_KEY: Record<string, string> = {
  self: "market.grader.self",
  script: "market.grader.script",
  ai: "market.grader.ai",
  hybrid: "market.grader.hybrid",
};

const kindLabel = (k: MarketKind) => t(KIND_KEY[k]);
const graderWord = (g: string) => (GRADER_KEY[g] ? t(GRADER_KEY[g]) : g);

function firstSentence(d: string, max = 96) {
  let s = (d || "").split(/(?<=[.!?])\s/)[0] ?? "";
  if (s.length > max) s = s.slice(0, max - 1).replace(/\s\S*$/, "") + "…";
  return s;
}

function itemMeta(it: PhoneMarketAnyItem): string {
  if (isSoon(it)) {
    return it.e.facts.slice(0, 2).map((f) => `${f.value} ${f.label.toLowerCase()}`).join(" · ") || t("market.shelf.comingSoonTitle");
  }
  if (it.paid) {
    const n = it.e.summary?.items ?? 0;
    return `${t("market.count.cards", { count: n, n: fmtNumber(n) })} · ${isOfficial(it.e.author, it.e.soldBy) ? "Etude" : it.e.author}`;
  }
  const e = it.e;
  const s = s_(e);
  if (e.kind === "theme") return s.theme.scheme === "light" ? t("market.meta.lightTheme") : t("market.meta.darkTheme");
  if (e.kind === "type") return t("market.meta.cardType", { graders: (s.types as any[]).map((ty) => graderWord(ty.grader)).join(", ") });
  if (e.kind === "plugin") {
    const n = s.plugin?.permissions?.length ?? 0;
    return t("market.meta.plugin", { count: n, n: fmtNumber(n) });
  }
  if (e.kind === "course") {
    const n = Number(s.course?.lessons ?? 0);
    return n > 0 ? t("market.meta.courseWithLessons", { count: n, n: fmtNumber(n) }) : t("market.meta.interactiveCourse");
  }
  const p = partsOf(s.decks).length;
  const count = Number(s.items ?? 0);
  const partsText = p > 1 ? ` · ${t("market.count.parts", { count: p, n: fmtNumber(p) })}` : "";
  return `${t("market.count.cards", { count, n: fmtNumber(count) })}${partsText}`;
}

function openInstalledEntry(e: MarketEntry) {
  const s = s_(e);
  if (e.kind === "deck") navigate(`/deck?name=${encodeURIComponent(e.installedIds[0] ?? s.decks[0])}`);
  else if (e.kind === "course") navigate(`/course?id=${encodeURIComponent(e.installedIds[0] ?? e.id)}`);
  else if (e.kind === "plugin") navigate("/settings#plugins");
  else if (e.kind === "theme") navigate("/settings#appearance");
  else navigate(`/types/${encodeURIComponent(s.types[0].id)}`);
}

/** 4-swatch square icon for themes at squircle size. */
function ThemeSquircle({ theme }: { theme: Theme }) {
  const v = theme.vars;
  return (
    <div className="relative grid size-full grid-cols-2 grid-rows-2 overflow-hidden">
      <span style={{ background: v["--background"] }} />
      <span style={{ background: v["--highlight"] ?? v["--primary"] }} />
      <span style={{ background: v["--card"] }} />
      <span style={{ background: v["--again"] ?? v["--accent"] }} />
      <span
        className="pointer-events-none absolute inset-0 grid place-items-center"
        style={{ background: "radial-gradient(circle, transparent 35%, rgb(0 0 0 / 0.16) 100%)" }}
      >
        <span
          className="grid size-6 place-items-center rounded-full shadow-sm"
          style={{ background: v["--card"], color: v["--primary"] }}
        >
          <Palette className="size-3.5" />
        </span>
      </span>
    </div>
  );
}

/**
 * A Market cover image. Until it has arrived, the loading shimmer covers its box (instead of the box's
 * empty background and hairline); then the image fades in. If it can't load, the box is left as it is.
 */
function MarketCover({ src, own = true, className, loading }: { src: string; own?: boolean; className: string; loading?: "lazy" }) {
  // Which src has arrived, so a new src starts over without an effect racing a cached image's load event.
  const [arrived, setArrived] = useState<string | null>(null);
  const shown = arrived === src;
  const props = {
    src,
    alt: "",
    loading,
    className: cn(className, "transition-opacity duration-300", shown ? "opacity-100" : "opacity-0"),
    onLoad: () => setArrived(src),
    onError: () => setArrived(src),
  };
  return (
    <>
      {!shown && <div aria-hidden className="m-shimmer pointer-events-none" style={{ position: "absolute", inset: 0 }} />}
      {own ? <EtudeImg {...props} /> : <img {...props} />}
    </>
  );
}

/** Rounded-square artwork icon for any Market item (48px, 96px, or 32px), with editorialSkinUrl fallback. */
function MarketSquircle({
  it,
  size = 48,
  className,
}: {
  it: PhoneMarketAnyItem;
  size?: number;
  className?: string;
}) {
  const radius = size >= 88 ? "rounded-[20px]" : size >= 44 ? "rounded-[10px]" : "rounded-[8px]";
  const fallbackArt = editorialSkinUrl(it.key);
  let content: React.ReactNode;
  if (isSoon(it)) {
    content = it.e.cover ? (
      <MarketCover src={api.comingSoonUrl(it.e.id, "cover")} loading="lazy" className="size-full object-cover object-center" />
    ) : fallbackArt ? (
      <img src={fallbackArt} alt="" loading="lazy" className="size-full object-cover object-center" />
    ) : (
      <div className="grid size-full place-items-center bg-card text-foreground/75">
        <Hourglass className="size-[42%]" strokeWidth={1.9} />
      </div>
    );
  } else if (it.paid) {
    content = it.e.cover ? (
      <MarketCover src={it.e.cover} own={false} loading="lazy" className="size-full object-cover object-center" />
    ) : fallbackArt ? (
      <img src={fallbackArt} alt="" loading="lazy" className="size-full object-cover object-center" />
    ) : (
      <div className="grid size-full place-items-center bg-card text-foreground/75">
        <Layers className="size-[42%]" strokeWidth={1.9} />
      </div>
    );
  } else {
    const e = it.e;
    if (e.kind === "theme") {
      content = <ThemeSquircle theme={s_(e).theme} />;
    } else if (e.cover) {
      content = <MarketCover src={api.marketCoverUrl(e.kind, e.id)} loading="lazy" className="size-full object-cover object-center" />;
    } else if (fallbackArt) {
      content = <img src={fallbackArt} alt="" loading="lazy" className="size-full object-cover object-center" />;
    } else {
      const Icon = KIND_ICON[e.kind];
      content = (
        <div className="grid size-full place-items-center bg-card text-foreground/75">
          <Icon className="size-[44%]" />
        </div>
      );
    }
  }

  return (
    <div
      style={{ width: size, height: size }}
      className={cn("pmk-icon", radius, className)}
    >
      {content}
    </div>
  );
}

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
function AppStoreRow({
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
function AppStoreShelf({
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
function PhoneFeaturedCarousel({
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
                  <ThemeMiniature theme={s_(it.e).theme} />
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

/** One centred message on the open canvas: no match, or no connection. */
export function PhoneMarketState({ icon, title, text, children }: { icon: React.ReactNode; title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="pmk-state" role="status">
      <span className="pmk-state-icon" aria-hidden="true">{icon}</span>
      <h2>{title}</h2>
      <p>{text}</p>
      <div>{children}</div>
    </div>
  );
}

/** An entry's page before the listing arrives: banner, icon and title, facts, then previews. */
export function PhoneDetailSkeleton({ label }: { label: string }) {
  return (
    <div className="m-market-phone m-reveal -mx-4" role="status" aria-label={label}>
      <div className="m-shimmer h-[270px]" />
      <div className="flex items-end gap-4 px-4 pt-5">
        <div className="m-shimmer size-24 shrink-0 rounded-[20px]" />
        <div className="flex flex-1 flex-col gap-2.5 pb-1">
          <div className="m-shimmer h-5 w-4/5 rounded-[6px]" />
          <div className="m-shimmer h-3.5 w-2/5 rounded-[5px]" />
          <div className="m-shimmer h-9 w-24 rounded-full" />
        </div>
      </div>
      <div className="mx-4 mt-6 h-16 border-y border-[var(--pmk-rule)]" />
      <div className="flex gap-3 overflow-hidden py-5 pl-4">
        <div className="m-shimmer h-[190px] w-[290px] shrink-0 rounded-[14px]" />
        <div className="m-shimmer h-[190px] w-[290px] shrink-0 rounded-[14px]" />
      </div>
    </div>
  );
}

/** The page's own shape while the listing loads: the featured poster with the next one peeking in, then rows. */
function PhoneMarketSkeleton({ label }: { label: string }) {
  return (
    <div className="m-reveal" role="status" aria-label={label}>
      <div className="m-shimmer mx-5 mb-3 h-6 w-28 rounded-[6px]" />
      <div className="flex gap-3 overflow-hidden pl-5">
        <div className="m-shimmer h-[376px] w-[calc(100%-44px)] shrink-0 rounded-[var(--et-r-xl)]" />
        <div className="m-shimmer h-[376px] w-24 shrink-0 rounded-[var(--et-r-xl)]" />
      </div>
      <div className="mt-8 px-5">
        <div className="m-shimmer mb-2.5 h-5 w-24 rounded-[6px]" />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-center gap-3.5 py-3">
            <div className="m-shimmer size-12 shrink-0 rounded-[10px]" />
            <div className="flex flex-1 flex-col gap-2">
              <div className="m-shimmer h-3.5 rounded-[5px]" style={{ width: `${50 + ((i * 17) % 30)}%` }} />
              <div className="m-shimmer h-3 w-32 rounded-[5px]" />
            </div>
            <div className="m-shimmer h-[30px] w-[72px] shrink-0 rounded-[var(--et-r-sm)]" />
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================================
// MOBILE MARKET BROWSE (HOME + SEARCH + CATEGORY + YOURS)
// ============================================================================

export function PhoneMarketBrowse({
  data,
  error,
  refreshing,
  tab,
  filter,
  freeOnly = false,
  onClearFreeOnly,
  query,
  setQuery,
  setTab,
  setFilter,
  items,
  decks,
  sort,
  setSort,
  soon,
  featured,
  shown,
  counts,
  yoursCount,
  hiddenAuthorsCount,
  paidAvailable,
  paidSignedIn,
  onRefresh,
  onOpen,
  onTry,
  onChanged,
  YoursComponent,
  SellingComponent,
}: {
  data: { repo: string; url: string; selectedTheme: string; entries: MarketEntry[] } | null;
  error: string | null;
  refreshing: boolean;
  tab: PhoneMarketTab;
  filter: PhoneMarketFilter;
  freeOnly?: boolean;
  onClearFreeOnly?(): void;
  query: string;
  setQuery(q: string): void;
  setTab(t: PhoneMarketTab): void;
  setFilter(f: PhoneMarketFilter): void;
  items: PhoneMarketItem[];
  /** The free decks, most downloaded first. */
  decks: PhoneMarketItem[];
  sort: MarketSort;
  setSort(s: MarketSort): void;
  soon: { paid: false; soon: true; key: string; e: PhoneSoonItem }[];
  featured: PhoneMarketItem[];
  shown: PhoneMarketAnyItem[];
  counts: Record<PhoneMarketFilter, number>;
  yoursCount: number;
  hiddenAuthorsCount: number;
  paidAvailable: boolean;
  paidSignedIn: boolean;
  onRefresh(): void;
  onOpen(it: PhoneMarketAnyItem): void;
  onTry(e: MarketEntry): void;
  onChanged(): void;
  YoursComponent: React.ReactNode;
  SellingComponent: React.ReactNode;
}) {
  const { t } = useI18n();
  const [sortOpen, setSortOpen] = useState(false);
  const sortLabel: Record<MarketSort, string> = { popular: t("market.sort.popular"), liked: t("market.sort.liked"), new: t("market.sort.new"), name: t("market.sort.name") };
  const [busyKeys, whileBusy] = useBusyKeys();
  const marketRootRef = useRef<HTMLDivElement>(null);
  const [applePrices, setApplePrices] = useState<Record<string, string>>({});
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const measure = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      const c = Math.min(1, Math.max(0, y / 56));
      marketRootRef.current?.style.setProperty("--phone-collapse", String(c));
    };
    window.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => window.removeEventListener("scroll", measure);
  }, []);

  const handleQuickAction = useCallback(
    async (it: PhoneMarketAnyItem) => {
      if (isSoon(it)) {
        onOpen(it);
        return;
      }
      if (it.paid) {
        if (it.e.installed === "installed") {
          navigate("/?library=1");
          return;
        }
        onOpen(it);
        return;
      }
      const f = it.e;
      if (f.kind === "theme") {
        if (f.installed === "installed") openInstalledEntry(f);
        else onTry(f);
        return;
      }
      if (f.installed === "installed") {
        openInstalledEntry(f);
        return;
      }
      await whileBusy(it.key, async () => {
        try {
          const r = await api.marketInstall(f.id, f.kind);
          if (f.kind === "plugin") notifyPluginsChanged();
          if (f.kind === "deck") announceDataChange();
          haptic("success");
          toast.success(
            r.result === "updated"
              ? t("market.toast.updatedEntry", { name: f.name })
              : t("market.toast.installedEntry", { name: f.name }),
            {
              description:
                f.kind === "deck" || f.kind === "course"
                  ? t("market.toast.inLibrary")
                  : f.kind === "plugin"
                    ? t(r.report?.pausedForPermissions ? "market.toast.pluginPaused" : "market.toast.pluginManage")
                    : undefined,
            },
          );
          onChanged();
        } catch (err) {
          haptic("error");
          toast.error(t("market.toast.installFailed"), { description: (err as Error).message });
        }
      });
    },
    [onOpen, onTry, onChanged, t, whileBusy],
  );

  const filterKinds: PhoneMarketFilter[] = useMemo(() => {
    const base: PhoneMarketFilter[] = isNativeApp()
      ? ["all", "deck", "course", "type", "theme"]
      : ["all", "deck", "course", "plugin", "type", "theme"];
    return base.filter((k) => k === "all" || counts[k] > 0);
  }, [counts]);

  const courses = useMemo(() => items.filter((it) => !it.paid && it.e.kind === "course"), [items]);
  const plugins = useMemo(() => items.filter((it) => !it.paid && it.e.kind === "plugin"), [items]);
  const cardTypes = useMemo(() => items.filter((it) => !it.paid && it.e.kind === "type"), [items]);
  const themes = useMemo(() => items.filter((it) => !it.paid && it.e.kind === "theme"), [items]);
  const paidDecks = useMemo(() => (freeOnly ? [] : items.filter((it) => it.paid)), [items, freeOnly]);
  const visibleSoon = useMemo(() => (freeOnly ? [] : soon), [soon, freeOnly]);
  const visibleFeatured = useMemo(() => (freeOnly ? featured.filter((it) => !it.paid) : featured), [featured, freeOnly]);
  const visibleShown = useMemo(() => (freeOnly ? shown.filter((it) => !it.paid && !isSoon(it)) : shown), [shown, freeOnly]);
  const hasUnownedPaid = useMemo(() => !freeOnly && paidDecks.some((it) => it.paid && !it.e.owned), [paidDecks, freeOnly]);

  useEffect(() => {
    if (freeOnly || canShowPurchases() || !hasUnownedPaid) {
      setApplePrices({});
      return;
    }
    let live = true;
    const loadPrices = () => {
      appleDecks()
        .then((ds) => {
          if (!live) return;
          const next: Record<string, string> = {};
          for (const d of ds) if (d.product?.displayPrice) next[d.listing] = d.product.displayPrice;
          setApplePrices(next);
        })
        .catch(() => {});
    };
    loadPrices();
    window.addEventListener(STOREKIT_EVENT, loadPrices);
    return () => {
      live = false;
      window.removeEventListener(STOREKIT_EVENT, loadPrices);
    };
  }, [freeOnly, hasUnownedPaid, paidSignedIn]);

  const headerTitle = tab === "library" ? t("market.tab.yours") : tab === "selling" ? t("market.tab.selling") : "Market";

  return (
    <div ref={marketRootRef} className="m-market-phone -mx-4 min-h-[100dvh] pb-10" data-phone-market>
      {/* Floating sticky top bar optically aligned flush with Market H1 */}
      <div className="m-top-scrim sticky top-0 z-30 flex items-center justify-between gap-2 px-4 pt-[calc(8px+env(safe-area-inset-top))] pb-[3px]">
        <div className="-ml-2.5 flex items-center gap-1.5">
          <PhoneMenuButton />
        </div>
        <span
          className="phone-collapse-nav-title pointer-events-none absolute left-1/2 -translate-x-1/2 truncate text-[17px] font-[620] tracking-[-0.018em] text-foreground"
        >
          {headerTitle}
        </span>

        <div className="flex items-center gap-0.5">
          {tab === "browse" && (
            <PhoneGlassButton
              label={t("market.search.ariaLabel")}
              onClick={() => {
                searchInputRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
                searchInputRef.current?.focus();
              }}
            >
              <Search className="size-[19px]" />
            </PhoneGlassButton>
          )}
          {tab !== "browse" && (
            <PhoneGlassButton label={t("market.action.refresh")} onClick={onRefresh} disabled={refreshing}>
              <RefreshCw className={cn("size-[17px]", refreshing && "animate-spin")} />
            </PhoneGlassButton>
          )}
          <PhoneAskButton />
        </div>
      </div>

      {/* App Store Large Display Title */}
      <div className="phone-collapse-title flex items-end justify-between px-5 pb-5">
        <h1 className="text-[34px] leading-[1.06] font-[640] tracking-[-0.035em] text-foreground">
          {headerTitle}
        </h1>
        {tab === "browse" && (yoursCount > 0 || isIOSApp()) && (
          <button
            type="button"
            onClick={() => {
              haptic("selection");
              setTab("library");
            }}
            className="mb-1 inline-flex items-center gap-1 rounded-[var(--et-r-sm)] bg-[var(--phone-wash)] px-3 py-1 text-[13px] font-semibold text-foreground/85 active:scale-95"
          >
            <span>{t("market.tab.yours")}</span>
            {yoursCount > 0 && <span className="text-foreground tabular-nums">{yoursCount}</span>}
          </button>
        )}
        {tab !== "browse" && (
          <button
            type="button"
            onClick={() => {
              haptic("selection");
              setTab("browse");
            }}
            className="mb-1 inline-flex items-center gap-1 rounded-[var(--et-r-sm)] bg-[var(--phone-wash)] px-3 py-1 text-[13px] font-semibold text-foreground active:scale-95"
          >
            {t("market.tab.discover")}
          </button>
        )}
      </div>

      {tab === "library" && <div key="mk-library" className="m-tab-in px-5">{YoursComponent}</div>}
      {tab === "selling" && <div key="mk-selling" className="m-tab-in px-5">{SellingComponent}</div>}

      {tab === "browse" && (
        <>
          {/* Always-visible Full-Pill Inline Search Market Bar */}
          <div className="mb-3.5 px-5">
            <div className="pmk-search-pill group">
              <Search className="size-[16px] shrink-0 text-muted-foreground" aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={isNativeApp() ? t("market.search.placeholderNative") : t("market.search.placeholderWeb")}
                aria-label={t("market.search.ariaLabel")}
                enterKeyHint="search"
                autoComplete="off"
                className="min-w-0 flex-1 truncate bg-transparent text-[16px] text-foreground outline-none placeholder:text-[13px] placeholder:tracking-[-0.01em] placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
              />
              {!query && (
                <button
                  type="button"
                  aria-label={t("market.action.refresh")}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={onRefresh}
                  disabled={refreshing}
                  className="hidden size-9 shrink-0 place-items-center text-muted-foreground group-focus-within:grid disabled:grid"
                >
                  <RefreshCw className={cn("size-[17px]", refreshing && "animate-spin")} />
                </button>
              )}
              {query && (
                <button
                  type="button"
                  aria-label={t("market.search.clear")}
                  onClick={() => {
                    haptic("light");
                    setQuery("");
                    searchInputRef.current?.focus();
                  }}
                  className="grid size-6 shrink-0 place-items-center rounded-full bg-foreground/15 text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Clean Borderless Tonal Text-Only Category Filter Chips */}
          <div
            hidden={!!error}
            className="mb-6 flex gap-2 overflow-x-auto px-5 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            role="group"
            aria-label={t("market.filter.ariaLabel")}
          >
            {freeOnly && onClearFreeOnly && (
              <button
                type="button"
                data-phone-free-only
                onClick={() => {
                  haptic("selection");
                  onClearFreeOnly();
                }}
                className="inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-full border-0 bg-[var(--phone-wash-strong)] px-3.5 text-[13.5px] font-semibold text-foreground active:scale-[0.94]"
              >
                <span>{t("home.market.freeOnlyChip")}</span>
                <X className="size-3.5" />
              </button>
            )}
            {filterKinds.map((f) => {
              const active = filter === f;
              const label = t(FILTER_KEY[f]);
              return (
                <button
                  key={f}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    haptic("selection");
                    setFilter(f);
                  }}
                  className={cn(
                    "inline-flex h-[34px] shrink-0 items-center rounded-full border-0 px-3.5 text-[13.5px] tracking-[-0.01em] transition-[transform,background-color,color] duration-150 active:scale-[0.94]",
                    active
                      ? "pmk-pill-primary font-semibold"
                      : "bg-[var(--phone-wash)] font-medium text-foreground/85",
                  )}
                >
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {error ? (
            <PhoneMarketState icon={<WifiOff />} title={t("market.error.offlineTitle")} text={t("market.error.offlineBody", { error })}>
              <button type="button" onClick={onRefresh} disabled={refreshing} className="pmk-sample-button pmk-pill-primary">
                {refreshing ? <Loader2 className="size-4 animate-spin" /> : t("market.action.tryAgain")}
              </button>
              <button type="button" onClick={() => setTab("library")} className="pmk-sample-button pmk-pill-surface">
                {t("market.error.seeWhatYouHave")}
              </button>
            </PhoneMarketState>
          ) : !data ? (
            <PhoneMarketSkeleton label={t("market.publish.loading")} />
          ) : query || filter !== "all" ? (
            <div key={`mk-filter:${filter}`} className="m-tab-in px-5">
              {visibleShown.length === 0 ? (
                <PhoneMarketState
                  icon={<SearchX />}
                  title={query ? t("market.search.emptyTitle", { query }) : t("market.search.results", { count: 0, n: fmtNumber(0) })}
                  text={t("market.phone.searchEmptyHint")}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      setFilter("all");
                    }}
                    className="pmk-sample-button pmk-pill-surface"
                  >
                    {t("market.search.showEverything")}
                  </button>
                </PhoneMarketState>
              ) : (
                <>
                  <div className="mb-1 flex items-center gap-3 text-[13px] font-medium text-muted-foreground">
                    <span>
                      {t("market.search.results", { count: visibleShown.length, n: fmtNumber(visibleShown.length) })}
                    </span>
                    {filter !== "all" && (
                      <button type="button" onClick={() => setFilter("all")} className="font-semibold text-primary">
                        {t("market.search.showEverything")}
                      </button>
                    )}
                    {visibleShown.length > 1 && (
                      <button
                        type="button"
                        onClick={() => (haptic("light"), setSortOpen(true))}
                        aria-label={`${t("market.sort.label")}: ${sortLabel[sort]}`}
                        className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-[var(--et-r-sm)] bg-foreground/[0.07] px-3 font-semibold text-foreground active:scale-95"
                        data-market-sort
                      >
                        <ArrowDownUp className="size-3.5 text-muted-foreground" />
                        {sortLabel[sort]}
                      </button>
                    )}
                  </div>
                  <ActionSheet
                    open={sortOpen}
                    onClose={() => setSortOpen(false)}
                    title={t("market.sort.label")}
                    groups={[MARKET_SORTS.map((s) => ({ label: sortLabel[s], hint: s === sort ? <Check className="size-4 text-primary" /> : undefined, onClick: () => setSort(s) }))]}
                  />
                  <div>
                    {visibleShown.map((it, idx) => (
                      <AppStoreRow
                        key={it.key}
                        it={it}
                        busy={busyKeys.has(it.key)}
                        applePrice={it.paid ? applePrices[it.e.listing] : undefined}
                        onOpen={() => onOpen(it)}
                        onQuickAction={() => void handleQuickAction(it)}
                        divider={idx < visibleShown.length - 1}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div key="mk-all" className="m-tab-in">
              <PhoneFeaturedCarousel
                items={visibleFeatured}
                busyKeys={busyKeys}
                applePrices={applePrices}
                onOpen={onOpen}
                onQuickAction={(it) => void handleQuickAction(it)}
              />

              <AppStoreShelf
                title={t("market.filter.decks")}
                items={decks}
                busyKeys={busyKeys}
                onSeeAll={() => setFilter("deck")}
                onOpen={onOpen}
                onQuickAction={(it) => void handleQuickAction(it)}
              />

              {plugins.length > 0 && (
                <AppStoreShelf
                  title={t("market.filter.plugins")}
                  items={plugins}
                  busyKeys={busyKeys}
                  onSeeAll={() => setFilter("plugin")}
                  onOpen={onOpen}
                  onQuickAction={(it) => void handleQuickAction(it)}
                />
              )}

              {courses.length > 0 && (
                <AppStoreShelf
                  title={t("market.filter.courses")}
                  items={courses}
                  busyKeys={busyKeys}
                  onSeeAll={() => setFilter("course")}
                  onOpen={onOpen}
                  onQuickAction={(it) => void handleQuickAction(it)}
                />
              )}

              {paidDecks.length > 0 && (
                <AppStoreShelf
                  title={canShowPurchases() || hasUnownedPaid ? t("market.shelf.paidDecksTitle") : t("market.shelf.yourDecksTitle")}
                  items={paidDecks}
                  busyKeys={busyKeys}
                  applePrices={applePrices}
                  onOpen={onOpen}
                  onQuickAction={(it) => void handleQuickAction(it)}
                />
              )}

              {cardTypes.length > 0 && (
                <AppStoreShelf
                  title={t("market.filter.types")}
                  items={cardTypes}
                  busyKeys={busyKeys}
                  onSeeAll={() => setFilter("type")}
                  onOpen={onOpen}
                  onQuickAction={(it) => void handleQuickAction(it)}
                />
              )}

              {themes.length > 0 && (
                <AppStoreShelf
                  title={t("market.filter.themes")}
                  items={themes}
                  busyKeys={busyKeys}
                  onSeeAll={() => setFilter("theme")}
                  onOpen={onOpen}
                  onQuickAction={(it) => void handleQuickAction(it)}
                />
              )}

              {visibleSoon.length > 0 && (
                <AppStoreShelf
                  title={t("market.shelf.comingSoonTitle")}
                  items={visibleSoon}
                  busyKeys={busyKeys}
                  onOpen={onOpen}
                  onQuickAction={(it) => void handleQuickAction(it)}
                />
              )}
            </div>
          )}

          {data && !error && (
            <p className="mt-6 px-5 text-[12px] leading-relaxed text-muted-foreground" data-age-note>
              {t("market.footer.ageRating")}
              {hiddenAuthorsCount > 0 && (
                <>
                  {" "}
                  {withSlot(
                    t("market.footer.hiddenAuthors", { count: hiddenAuthorsCount, n: fmtNumber(hiddenAuthorsCount), link: "\0" }),
                    <button
                      type="button"
                      className="text-primary underline underline-offset-2"
                      onClick={() => navigate("/settings#privacy")}
                    >
                      {t("market.footer.showAgainLink")}
                    </button>,
                  )}
                </>
              )}
              {paidAvailable && !paidSignedIn ? "" : ""}
            </p>
          )}
        </>
      )}
    </div>
  );
}

// ============================================================================
// CLEAN SWIPEABLE PREVIEW GALLERY + APP-STORE LIGHTBOX (Done + dots only)
// ============================================================================

type PhonePreviewSlide =
  | { kind: "image"; src: string; own?: boolean }
  | { kind: "video"; src: string }
  | { kind: "node"; node: React.ReactNode };

function PhonePreviewClip({ src, label }: { src: string; label: string }) {
  const resolved = useEtudeSrc(src);
  return <video src={resolved} muted loop playsInline autoPlay aria-label={label} />;
}

/** App-Store full-screen swipeable lightbox: ONLY Done + bottom pagination dots (no Prev/Next/Zoom buttons). */
function PhoneShotLightbox({
  slides,
  initialIndex,
  name,
  onClose,
}: {
  slides: { src: string; own?: boolean }[];
  initialIndex: number;
  name: string;
  onClose(): void;
}) {
  const { t, fmtNumber } = useI18n();
  const railRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(Math.max(0, Math.min(slides.length - 1, initialIndex)));

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const targetLeft = active * rail.clientWidth;
    rail.scrollLeft = targetLeft;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        const rail = railRef.current;
        if (!rail || slides.length <= 1) return;
        e.preventDefault();
        const delta = e.key === "ArrowRight" ? 1 : -1;
        const next = Math.max(0, Math.min(slides.length - 1, active + delta));
        setActive(next);
        rail.scrollTo({ left: next * rail.clientWidth, behavior: "smooth" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, active, slides.length]);

  const handleScroll = () => {
    const rail = railRef.current;
    if (!rail || rail.clientWidth <= 0) return;
    const idx = Math.round(rail.scrollLeft / rail.clientWidth);
    const clamped = Math.max(0, Math.min(slides.length - 1, idx));
    if (clamped !== active) setActive(clamped);
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="pmk-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={t("market.gallery.lightboxLabel", { name, current: fmtNumber(active + 1), total: fmtNumber(slides.length) })}
      data-phone-lightbox
    >
      <div className="pmk-lb-bar">
        <button
          type="button"
          className="pmk-lb-done"
          onClick={() => {
            haptic("light");
            onClose();
          }}
        >
          {t("editor.common.done")}
        </button>
      </div>
      <div ref={railRef} className="pmk-lb-rail" onScroll={handleScroll}>
        {slides.map((slide, idx) => (
          <div key={`${slide.src}-${idx}`} className="pmk-lb-slide">
            <div className="pmk-lb-frame">
              {slide.own === false ? (
                <img src={slide.src} alt={t("market.gallery.screenshotAlt", { name, n: fmtNumber(idx + 1) })} />
              ) : (
                <EtudeImg src={slide.src} alt={t("market.gallery.screenshotAlt", { name, n: fmtNumber(idx + 1) })} />
              )}
            </div>
          </div>
        ))}
      </div>
      {slides.length > 1 && (
        <div className="pmk-lb-foot">
          <div className="pmk-lb-dots" aria-hidden="true">
            {slides.map((_, idx) => (
              <i key={idx} className={idx === active ? "is-on" : undefined} />
            ))}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

function PhonePreviewGallery({ name, slides }: { name: string; slides: PhonePreviewSlide[] }) {
  const { t, fmtNumber } = useI18n();
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  const imageSlides = useMemo(
    () =>
      slides.flatMap((s, idx) =>
        s.kind === "image" ? [{ src: s.src, own: s.own, slideIndex: idx }] : [],
      ),
    [slides],
  );

  if (!slides.length) return null;

  return (
    <>
      <div className="pmk-shots" data-phone-preview-shots>
        {slides.map((s, idx) => {
          if (s.kind === "image") {
            const lbIndex = imageSlides.findIndex((item) => item.slideIndex === idx);
            return (
              <button
                key={`${s.src}-${idx}`}
                type="button"
                className={cn("pmk-shot-card", slides.length === 1 && "is-single")}
                aria-label={t("market.gallery.openScreenshot")}
                onClick={() => {
                  haptic("light");
                  if (lbIndex >= 0) setLightboxIdx(lbIndex);
                }}
              >
                {s.own === false ? (
                  <img
                    src={s.src}
                    alt={t("market.gallery.screenshotAlt", { name, n: fmtNumber(idx + 1) })}
                    loading={idx <= 2 ? undefined : "lazy"}
                  />
                ) : (
                  <EtudeImg
                    src={s.src}
                    alt={t("market.gallery.screenshotAlt", { name, n: fmtNumber(idx + 1) })}
                    loading={idx <= 2 ? undefined : "lazy"}
                  />
                )}
              </button>
            );
          }
          if (s.kind === "video") {
            return (
              <div key={`${s.src}-${idx}`} className={cn("pmk-shot-card is-node", slides.length === 1 && "is-single")}>
                <PhonePreviewClip src={s.src} label={t("market.gallery.previewVideo", { name })} />
              </div>
            );
          }
          return (
            <div key={`node-${idx}`} className={cn("pmk-shot-card is-node", slides.length === 1 && "is-single")}>
              {s.node}
            </div>
          );
        })}
      </div>

      {lightboxIdx !== null && imageSlides.length > 0 && (
        <PhoneShotLightbox
          slides={imageSlides}
          initialIndex={lightboxIdx}
          name={name}
          onClose={() => setLightboxIdx(null)}
        />
      )}
    </>
  );
}

/** Capped "What's inside" chip list: first 6 items + clean disclosure toggle so 20+ tags never flood the page. */
function WhatsInsideChips({ title, items }: { title: string; items: string[] }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? items : items.slice(0, 6);
  const hasMore = items.length > 6;

  return (
    <section className="mx-4 border-b border-[var(--pmk-rule)] py-5">
      <h2 className="mb-3 text-[18px] font-bold tracking-[-0.025em] text-foreground">{title}</h2>
      <div className="flex flex-wrap gap-2">
        {shown.map((x, i) => (
          <span
            key={i}
            className="rounded-full bg-[var(--phone-wash)] px-3.5 py-1.5 text-[13.5px] font-medium text-foreground"
          >
            {x}
          </span>
        ))}
      </div>
      {hasMore && (
        <button
          type="button"
          onClick={() => {
            haptic("light");
            setExpanded((v) => !v);
          }}
          className="mt-3 text-[13.5px] font-semibold text-foreground/80 active:opacity-70"
        >
          {expanded ? t("market.phone.showLess") : t("market.phone.showAll", { n: fmtNumber(items.length) })}
        </button>
      )}
    </section>
  );
}

// ============================================================================
// MOBILE DETAIL PAGE SHELL (Full-Bleed Top Fade Banner + Dynamic .hero-scrolled)
// ============================================================================

export interface DetailMetric {
  key: string;
  top: string;
  value: React.ReactNode;
  sub: string;
}

export interface DetailInfoRow {
  label: string;
  value: React.ReactNode;
}

function PhoneDetailShell({
  item,
  title,
  subtitle,
  aboutHeading,
  officialBadge,
  heroMedia,
  primaryCta,
  compactCta,
  secondaryCta,
  metrics,
  whatsNew,
  previewSection,
  description,
  extraSections,
  ratingsSection,
  infoRows,
  sourceUrl,
  entryKey,
  authorToHide,
  authorHidden,
  onHideAuthor,
  onShowAuthor,
  notice,
  onBack,
}: {
  item: PhoneMarketAnyItem;
  title: string;
  subtitle: string;
  aboutHeading: string;
  officialBadge?: boolean;
  heroMedia?: React.ReactNode;
  primaryCta?: React.ReactNode;
  compactCta?: React.ReactNode;
  secondaryCta?: React.ReactNode;
  metrics: DetailMetric[];
  whatsNew?: { version: string; date?: string; note: string } | null;
  previewSection?: React.ReactNode;
  description: string;
  extraSections?: React.ReactNode;
  ratingsSection?: React.ReactNode;
  infoRows: DetailInfoRow[];
  sourceUrl?: string | null;
  entryKey: string;
  authorToHide?: string | null;
  authorHidden?: boolean;
  onHideAuthor?(): void;
  onShowAuthor?(): void;
  notice?: React.ReactNode;
  onBack(): void;
}) {
  const { t } = useI18n();
  const [folded, setFolded] = useState(false);
  const [heroScrolled, setHeroScrolled] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef<HTMLDivElement>(null);

  const fallbackHeroUrl = editorialSkinUrl(entryKey);
  const resolvedHero = heroMedia ?? (fallbackHeroUrl ? <img src={fallbackHeroUrl} alt="" /> : undefined);
  const hasHero = Boolean(resolvedHero);

  useEffect(() => {
    window.scrollTo(0, 0);
    setFolded(false);
    setHeroScrolled(false);
    setDescExpanded(false);
  }, [entryKey]);

  useEffect(() => {
    let raf = 0;
    const measure = () => {
      raf = 0;
      const el = headerRef.current;
      const rect = el?.getBoundingClientRect();
      const nextFolded = rect ? rect.bottom < 74 : false;
      setFolded(nextFolded);
      setHeroScrolled(window.scrollY > 110 || nextFolded);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    measure();
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  const copyLink = () => {
    navigator.clipboard.writeText(entryLink(entryKey)).then(
      () => {
        haptic("success");
        toast.success(t("market.menu.linkCopied"), { description: t("market.menu.linkCopiedDesc") });
      },
      () => toast.error(t("market.menu.copyFailed")),
    );
  };

  const shareEntry = () => {
    const url = entryLink(entryKey);
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      navigator.share({ title, url }).catch((err: unknown) => {
        if ((err as { name?: string })?.name !== "AbortError") copyLink();
      });
      return;
    }
    copyLink();
  };

  const reportProblem = () => {
    openMail(reportMail({ name: title, key: entryKey }));
    toast(t("market.menu.reportToast"), {
      description: t("market.menu.reportToastDesc", { email: CONTACT_EMAIL }),
    });
  };

  const menuGroups: SheetAction[][] = [
    [
      { label: t("market.menu.copyLink"), icon: Link2, onClick: copyLink },
      ...(sourceUrl
        ? [
            {
              label: t("market.detail.seeFilesOnGithub"),
              icon: ExternalLink,
              onClick: () => window.open(sourceUrl, "_blank", "noreferrer"),
            },
          ]
        : []),
      { label: t("market.menu.report"), icon: Flag, onClick: reportProblem },
    ],
    ...(authorToHide
      ? [
          [
            authorHidden
              ? { label: t("market.menu.showAuthor", { author: authorToHide }), icon: Eye, onClick: () => onShowAuthor?.() }
              : {
                  label: t("market.menu.hideAuthor", { author: authorToHide }),
                  icon: EyeOff,
                  tone: "danger" as const,
                  onClick: () => onHideAuthor?.(),
                },
          ],
        ]
      : []),
  ];

  const descParas = useMemo(() => paragraphs(description || t("market.detail.noDescription")), [description, t]);
  const longDesc = description.length > 155 || descParas.length > 1;

  return (
    <div
      className={cn(
        "m-market-detail -mx-4 min-h-[100dvh] pb-14",
        hasHero && "has-detail-hero",
        heroScrolled && "hero-scrolled",
      )}
      data-phone-market-detail={entryKey}
    >
      {/* Floating Top Chrome: < Market + Share + ... over protective scrim; folded left-aligned flex title prevents CTA collision */}
      <div
        className={cn(
          "m-market-bar fixed inset-x-0 top-0 z-30 flex items-center justify-between gap-2 px-4 pt-[calc(0.6rem+env(safe-area-inset-top))] pb-2.5",
          folded && "is-folded",
        )}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <button
            type="button"
            aria-label={t("market.notFound.back")}
            onClick={() => {
              haptic("light");
              onBack();
            }}
            className="pmk-back-btn -ml-2 inline-flex h-10 shrink-0 items-center gap-0.5 rounded-[var(--et-r-control)] px-1.5 text-[16px] font-medium tracking-[-0.015em] text-foreground active:opacity-70"
          >
            <ChevronLeft className="size-[22px] shrink-0" strokeWidth={2.2} />
            {!folded && <span>Market</span>}
          </button>

          {folded && (
            <div className="flex min-w-0 flex-1 items-center gap-2 pr-1">
              <MarketSquircle it={item} size={28} />
              <span className="truncate text-[15px] font-semibold tracking-[-0.02em] text-foreground">
                {title}
              </span>
            </div>
          )}
        </div>

        <div className="-mr-2 flex shrink-0 items-center gap-1">
          {!folded && (
            <PhoneGlassButton
              label={t("market.menu.copyLink")}
              onClick={shareEntry}
              className="!size-10"
            >
              <Share className="size-[19px]" strokeWidth={1.9} />
            </PhoneGlassButton>
          )}
          {folded && compactCta && <div className="m-glass-pop-in">{compactCta}</div>}
          <PhoneGlassButton
            label={t("market.menu.moreOptions")}
            onClick={() => setMenuOpen(true)}
            className="!size-10"
          >
            <MoreHorizontal className="size-[20px]" />
          </PhoneGlassButton>
        </div>
      </div>

      {/* Full-bleed top fade artwork banner overlapping behind the 96x96 rounded square icon */}
      {resolvedHero ? (
        <div className="pmk-hero-banner" data-phone-hero-banner>
          <div className="size-full">{resolvedHero}</div>
        </div>
      ) : (
        <div className="h-[calc(4.4rem+env(safe-area-inset-top))]" />
      )}

      {notice && <div className="relative z-10 px-4 pt-2">{notice}</div>}

      {/* Header Block: 96x96 Rounded Square Icon + Title/Creator Attribution + Prominent CTA */}
      <div ref={headerRef} className="pmk-detail-head flex items-stretch gap-4 px-4 pt-2 pb-5">
        <MarketSquircle it={item} size={96} className="pmk-detail-icon" />
        <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
          <div>
            <h1 className="line-clamp-2 text-[21px] leading-[1.18] font-bold tracking-[-0.028em] text-foreground">
              {title}
            </h1>
            {officialBadge ? (
              <div className="mt-1 inline-flex items-center gap-1 text-[13px] font-medium text-[var(--phone-sub,var(--muted-foreground))]">
                <span>{t("market.phone.officialVerified")}</span>
                <Check className="size-[13px] shrink-0 opacity-75" strokeWidth={2.1} aria-hidden="true" />
              </div>
            ) : (
              <p className="mt-1 truncate text-[13.5px] leading-snug text-[var(--phone-sub,var(--muted-foreground))]">
                {subtitle}
              </p>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {primaryCta}
            {secondaryCta}
          </div>
        </div>
      </div>

      {/* Balanced 3-Column Hairline Metadata Strip with proper horizontal padding */}
      {metrics.length > 0 && (
        <div className="px-4">
          <div
            className="grid border-y border-[var(--pmk-rule)] py-3"
            style={{ gridTemplateColumns: `repeat(${Math.min(3, metrics.length)}, minmax(0, 1fr))` }}
          >
            {metrics.slice(0, 3).map((m, idx) => (
              <div
                key={m.key}
                className={cn(
                  "flex min-w-0 flex-col items-center justify-center px-2 text-center",
                  idx > 0 && "border-l border-[var(--pmk-rule)]",
                )}
              >
                <span className="max-w-full truncate text-[10px] font-bold tracking-[0.06em] text-muted-foreground uppercase">
                  {m.top}
                </span>
                <div className="mt-1 flex max-w-full items-center justify-center gap-1 truncate text-[16px] leading-tight font-bold tracking-[-0.02em] text-foreground tabular-nums">
                  {m.value}
                </div>
                <span className="mt-0.5 max-w-full truncate text-[11px] text-muted-foreground">{m.sub}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Clean Swipeable Preview Carousel */}
      {previewSection && (
        <section className="pmk-rail-section py-5">
          <h2 className="mb-3 px-4 text-[18px] font-bold tracking-[-0.025em] text-foreground">{t("market.gallery.previews")}</h2>
          {previewSection}
        </section>
      )}

      {/* About Section + Expandable Description */}
      <section className="mx-4 border-b border-[var(--pmk-rule)] py-5">
        <h2 className="mb-2.5 text-[18px] font-bold tracking-[-0.025em] text-foreground">{aboutHeading}</h2>
        <div className="relative">
          <div className={cn("space-y-3 text-[15px] leading-[1.58] text-foreground/88", !descExpanded && longDesc && "line-clamp-3")}>
            {descParas.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
          {longDesc && !descExpanded && (
            <div className="mt-1.5 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  haptic("light");
                  setDescExpanded(true);
                }}
                className="text-[14px] font-semibold text-foreground active:opacity-70"
              >
                {t("market.phone.showMore")}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Kind-specific sections (What's inside, Card types, Permissions, Live TypePreview, Sample cards) */}
      {extraSections}

      {/* What's New block when present */}
      {whatsNew && (
        <section className="mx-4 border-b border-[var(--pmk-rule)] py-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[18px] font-bold tracking-[-0.025em] text-foreground">{t("market.phone.whatsNew")}</h2>
            {whatsNew.date && <span className="text-[13px] text-muted-foreground">{whatsNew.date}</span>}
          </div>
          <div className="mt-1 text-[13px] font-medium text-muted-foreground">{t("market.detail.version")} {whatsNew.version}</div>
          <p className="mt-2 text-[14.5px] leading-relaxed text-foreground/90">{whatsNew.note}</p>
        </section>
      )}

      {/* Ratings, Votes & Comments (IMG_6196) */}
      {ratingsSection}

      {/* Information Table (IMG_6197) */}
      <section className="mx-4 pt-5 pb-2">
        <h2 className="mb-2 text-[18px] font-bold tracking-[-0.025em] text-foreground">{t("market.phone.information")}</h2>
        <dl className="divide-y divide-[var(--pmk-rule)]">
          {infoRows.map((row) => (
            <div key={row.label} className="flex items-baseline justify-between gap-4 py-3 text-[14.5px]">
              <dt className="shrink-0 text-muted-foreground">{row.label}</dt>
              <dd className="min-w-0 text-right font-medium text-foreground">{row.value}</dd>
            </div>
          ))}
        </dl>

        {/* Bottom Action Links */}
        <div className="mt-1 divide-y divide-[var(--pmk-rule)] border-t border-[var(--pmk-rule)]">
          {sourceUrl && (
            <a
              href={sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between py-3.5 text-[15px] font-medium text-foreground active:opacity-70"
            >
              <span>{t("market.detail.seeFilesOnGithub")}</span>
              <ExternalLink className="size-[18px] text-muted-foreground" strokeWidth={1.9} />
            </a>
          )}
          <button
            type="button"
            onClick={copyLink}
            className="flex w-full items-center justify-between py-3.5 text-left text-[15px] font-medium text-foreground active:opacity-70"
          >
            <span>{t("market.menu.copyLink")}</span>
            <Link2 className="size-[18px] text-muted-foreground" strokeWidth={1.9} />
          </button>
          <button
            type="button"
            onClick={reportProblem}
            className="flex w-full items-center justify-between py-3.5 text-left text-[15px] font-medium text-foreground active:opacity-70"
          >
            <span>{t("market.menu.report")}</span>
            <AlertTriangle className="size-[18px] text-muted-foreground" strokeWidth={1.9} />
          </button>
        </div>
      </section>

      <ActionSheet open={menuOpen} onClose={() => setMenuOpen(false)} title={title} groups={menuGroups} />
    </div>
  );
}

// ============================================================================
// FREE ENTRY DETAIL (DECK / PLUGIN / COURSE / CARD TYPE / THEME)
// ============================================================================

export function PhoneFreeEntryDetail({
  entry,
  all,
  repo,
  inUse,
  trying,
  signedIn,
  notice,
  authorToHide,
  authorHidden,
  onHideAuthor,
  onShowAuthor,
  onTry,
  onKeep,
  onBack,
  onOpen,
  onInstalled,
  typePreview,
}: {
  entry: MarketEntry;
  all: MarketEntry[];
  repo: string;
  inUse: boolean;
  trying: boolean;
  signedIn: boolean;
  notice: React.ReactNode;
  authorToHide: string | null;
  authorHidden: boolean;
  onHideAuthor(): void;
  onShowAuthor(): void;
  onTry(): void;
  onKeep(): void;
  onBack(): void;
  onOpen(e: MarketEntry): void;
  onInstalled(): void;
  typePreview?: React.ReactNode;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<null | "install" | "use">(null);
  const s = s_(entry);
  const sKey = `${entry.kind}/${entry.id}`;
  const [stats, setStats] = useEntryStats(sKey);

  const install = async (use = false) => {
    setBusy(use ? "use" : "install");
    try {
      const r = await api.marketInstall(entry.id, entry.kind, { use });
      if (entry.kind === "theme" && use) {
        const themesRes = await api.themes();
        const sel = themesRes.themes.find((x) => x.id === r.ids[0]);
        if (sel) applyTheme(sel);
      }
      if (entry.kind === "plugin") notifyPluginsChanged();
      if (entry.kind === "deck") announceDataChange();
      haptic("success");
      toast.success(
        r.result === "unchanged"
          ? t(ALREADY_LATEST_KEY[entry.kind])
          : r.result === "updated"
            ? t("market.toast.updatedEntry", { name: entry.name })
            : t("market.toast.installedEntry", { name: entry.name }),
        {
          description:
            entry.kind === "theme"
              ? use
                ? t("market.toast.themeOnNow")
                : t("market.toast.themePickSettings")
              : entry.kind === "course"
                ? t("market.toast.courseInLibrary")
                : entry.kind === "plugin"
                  ? t(r.report?.pausedForPermissions ? "market.toast.pluginPaused" : "market.toast.pluginManage")
                  : t("market.paid.installReport", {
                      created: fmtNumber(r.report.items.created),
                      updated: fmtNumber(r.report.items.updated),
                    }),
        },
      );
      onInstalled();
    } catch (e) {
      haptic("error");
      toast.error(t("market.toast.installFailed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const item: PhoneMarketItem = { paid: false, key: sKey, e: entry };
  const isOfficialEntry = entry.kind !== "theme" && isOfficial(entry.author);

  // Primary & Compact Header CTAs
  let primaryCta: React.ReactNode;
  let secondaryCta: React.ReactNode = null;
  let compactCta: React.ReactNode;

  const pillCls =
    "pmk-pill-primary inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-6 text-[14.5px] font-bold tracking-[-0.01em] transition-transform active:scale-95 disabled:opacity-55";
  const secCls =
    "pmk-pill-surface inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-5 text-[14px] font-semibold transition-transform active:scale-95 disabled:opacity-55";

  if (entry.kind === "theme") {
    if (inUse) {
      primaryCta = (
        <span className="inline-flex h-[34px] items-center gap-1.5 rounded-full bg-foreground/[0.09] px-4 text-[14px] font-semibold text-foreground/75">
          <Check className="size-4" strokeWidth={2.6} /> {t("market.state.inUse")}
        </span>
      );
      compactCta = (
        <span className="m-glass-pill inline-flex h-9 items-center rounded-full px-3.5 text-[13px] font-semibold text-foreground/80">
          {t("market.state.inUse")}
        </span>
      );
    } else if (trying) {
      primaryCta = (
        <button type="button" onClick={onKeep} className={pillCls} data-keep-detail>
          {t("market.tryBar.keep")}
        </button>
      );
      compactCta = (
        <button type="button" onClick={onKeep} className="pmk-pill-primary inline-flex h-[34px] items-center rounded-full px-4 text-[13.5px] font-bold active:scale-95">
          {t("market.tryBar.keep")}
        </button>
      );
    } else {
      primaryCta = (
        <button type="button" onClick={onTry} className={pillCls} data-try-on={entry.id}>
          {t("market.action.tryOn")}
        </button>
      );
      secondaryCta = (
        <button type="button" disabled={!!busy} onClick={() => void install(true)} className={secCls}>
          {busy === "use" ? <Loader2 className="size-4 animate-spin" /> : t("market.action.use")}
        </button>
      );
      compactCta = (
        <button type="button" onClick={onTry} className="pmk-pill-primary inline-flex h-[34px] items-center rounded-full px-4 text-[13.5px] font-bold active:scale-95">
          {t("market.action.tryIt")}
        </button>
      );
    }
  } else if (entry.installed === "installed") {
    primaryCta = (
      <button type="button" onClick={() => openInstalledEntry(entry)} className={secCls}>
        {t("market.action.open")}
      </button>
    );
    compactCta = (
      <button type="button" onClick={() => openInstalledEntry(entry)} className="m-glass-pill inline-flex h-[34px] items-center rounded-full px-4 text-[13.5px] font-bold text-foreground active:scale-95">
        {t("market.action.open")}
      </button>
    );
  } else if (entry.installed === "update") {
    primaryCta = (
      <button
        type="button"
        disabled={!!busy}
        onClick={() => void install(false)}
        className={pillCls}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-3.5" />}
        {t("market.action.update")}
      </button>
    );
    secondaryCta = (
      <button type="button" onClick={() => openInstalledEntry(entry)} className={secCls}>
        {t("market.action.open")}
      </button>
    );
    compactCta = (
      <button
        type="button"
        disabled={!!busy}
        onClick={() => void install(false)}
        className="pmk-pill-primary inline-flex h-[34px] items-center rounded-full px-4 text-[13.5px] font-bold active:scale-95"
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : t("market.action.update")}
      </button>
    );
  } else {
    primaryCta = (
      <button
        type="button"
        disabled={!!busy}
        onClick={() => void install(false)}
        className={pillCls}
        data-install={entry.id}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : t("market.action.getIt")}
      </button>
    );
    compactCta = (
      <button
        type="button"
        disabled={!!busy}
        onClick={() => void install(false)}
        className="pmk-pill-primary inline-flex h-[34px] items-center rounded-full px-4 text-[13.5px] font-bold active:scale-95"
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : t("market.action.getIt")}
      </button>
    );
  }

  // Balanced 3-column metadata strip (Primary stat · Size · Ratings)
  const share = approval(stats);
  const totalVotes = (stats?.likes ?? 0) + (stats?.dislikes ?? 0);
  const metrics: DetailMetric[] = [];

  if (entry.kind === "deck") {
    const count = Number(s.items ?? 0);
    metrics.push({ key: "cards", top: t("market.detail.cardsLabel", { count }), value: fmtNumber(count), sub: t("market.kind.deck") });
  } else if (entry.kind === "course" && Number(s.course?.lessons ?? 0) > 0) {
    const count = Number(s.course.lessons);
    metrics.push({ key: "lessons", top: t("market.detail.lessonsLabel", { count }), value: fmtNumber(count), sub: t("market.kind.course") });
  } else if (entry.kind === "plugin") {
    const perms = s.plugin?.permissions?.length ?? 0;
    metrics.push({ key: "perms", top: t("market.detail.permissions"), value: fmtNumber(perms), sub: t("market.kind.plugin") });
  } else if (entry.kind === "theme") {
    metrics.push({ key: "look", top: t("market.detail.look"), value: s.theme.scheme === "light" ? t("market.detail.schemeLight") : t("market.detail.schemeDark"), sub: t("market.kind.theme") });
  } else if (entry.kind === "type") {
    metrics.push({ key: "grader", top: t("market.detail.checks"), value: graderWord(s.types?.[0]?.grader ?? "self"), sub: t("market.kind.type") });
  } else {
    metrics.push({ key: "kind", top: t("market.phone.category"), value: kindLabel(entry.kind), sub: t("market.state.free") });
  }

  metrics.push({
    key: "size",
    top: t("market.detail.size"),
    value: kb(entry.bytes),
    sub: `v${entry.version}`,
  });

  metrics.push({
    key: "rating",
    top: totalVotes ? t("market.social.votes", { count: totalVotes, n: compact(totalVotes) }) : t("market.phone.ratings"),
    value: share ? (
      <>
        <ThumbsUp className="size-4 text-foreground" strokeWidth={2.2} />
        <span>{share}</span>
      </>
    ) : (
      "—"
    ),
    sub: totalVotes ? t("market.phone.approval") : t("market.social.noVotesYet"),
  });

  const p = partsOf(entry.kind === "deck" ? s.decks : []);
  const deckTypes: { id: string; name: string }[] = entry.kind === "deck" ? s.types ?? [] : [];
  const courseParts: string[] =
    entry.kind === "course" ? (s.course?.units?.length ? s.course.units : s.course?.lessonTitles ?? []) : [];
  const pluginPerms: string[] = entry.kind === "plugin" ? s.plugin?.permissions ?? [] : [];

  const heroMedia =
    entry.kind === "theme" ? (
      <ThemeMiniature theme={s.theme} />
    ) : entry.cover ? (
      <MarketCover src={api.marketCoverUrl(entry.kind, entry.id)} className="size-full object-cover object-center" />
    ) : undefined;

  const infoRows: DetailInfoRow[] = [
    { label: t("market.phone.creator"), value: isOfficialEntry ? "Etude" : entry.author },
    { label: t("market.detail.version"), value: `v${entry.version}` },
    ...(entry.updated ? [{ label: t("market.detail.updated"), value: niceDate(entry.updated) }] : []),
    { label: t("market.phone.category"), value: kindLabel(entry.kind) },
    ...(entry.kind === "deck" ? [{ label: t("market.detail.cardsLabel", { count: Number(s.items ?? 0) }), value: fmtNumber(Number(s.items ?? 0)) }] : []),
    ...(entry.kind === "course" && Number(s.course?.lessons ?? 0) > 0
      ? [{ label: t("market.detail.lessonsLabel", { count: Number(s.course.lessons) }), value: fmtNumber(Number(s.course.lessons)) }]
      : []),
    ...(entry.kind === "type"
      ? [{ label: t("market.detail.checks"), value: (s.types as any[]).map((ty) => graderWord(ty.grader)).join(", ") }]
      : []),
    ...(entry.kind === "theme" ? [{ label: t("market.detail.look"), value: s.theme.scheme === "light" ? t("market.detail.schemeLight") : t("market.detail.schemeDark") }] : []),
    ...(stats && stats.downloads > 0 ? [{ label: t("market.social.downloads"), value: compact(stats.downloads) }] : []),
    { label: t("market.detail.size"), value: kb(entry.bytes) },
    { label: t("market.phone.compatibility"), value: t(isIOSApp() ? "market.phone.compatibilityApple" : "market.phone.compatibilityAll") },
    { label: t("market.detail.age"), value: <span data-age-rating>13+</span> },
    { label: t("market.phone.price"), value: t("market.state.free") },
  ];

  const entryMedia = (entry as MarketEntry & { media?: string[] }).media ?? [];
  const freeSlides: PhonePreviewSlide[] = useMemo(() => {
    const out: PhonePreviewSlide[] = [];
    const deviceMedia = mediaForDevice(entryMedia);
    if (deviceMedia.length === 0) {
      if (entry.kind === "theme") {
        out.push({ kind: "node", node: <ThemeMiniature theme={s.theme} /> });
      } else if (entry.cover) {
        out.push({ kind: "image", src: api.marketCoverUrl(entry.kind, entry.id), own: true });
      }
    }
    const base = api.marketCoverUrl(entry.kind, entry.id);
    for (const i of deviceMedia) {
      const u = new URL(base, location.origin);
      u.pathname = u.pathname.replace("/cover/", "/media/") + `/${i}`;
      const src = u.pathname + u.search;
      if (/\.(mp4|webm)$/.test(entryMedia[i])) out.push({ kind: "video", src });
      else out.push({ kind: "image", src, own: true });
    }
    return out;
  }, [entry.kind, entry.id, entry.cover, entryMedia, s.theme]);

  return (
    <PhoneDetailShell
      item={item}
      title={entry.name}
      subtitle={isOfficialEntry ? "Etude" : t("market.detail.by", { author: entry.author })}
      aboutHeading={t(ABOUT_KEY[entry.kind])}
      officialBadge={isOfficialEntry}
      heroMedia={heroMedia}
      primaryCta={primaryCta}
      secondaryCta={secondaryCta}
      compactCta={compactCta}
      metrics={metrics}
      whatsNew={
        entry.updated
          ? {
              version: String(entry.version),
              date: niceDate(entry.updated),
              note:
                entry.installed === "update"
                  ? t("market.phone.updateNote")
                  : t("market.phone.latestRelease", { name: entry.name }),
            }
          : null
      }
      previewSection={freeSlides.length > 0 ? <PhonePreviewGallery name={entry.name} slides={freeSlides} /> : undefined}
      description={entry.description}
      extraSections={
        <>
          {entry.kind === "deck" && <PhoneSampleCards entry={entry} size={kb(entry.bytes)} />}
          {p.length > 1 && <WhatsInsideChips key={sKey} title={t("market.detail.whatsInside")} items={p} />}
          {courseParts.length > 0 && (
            <section className="mx-4 border-b border-[var(--pmk-rule)] py-5">
              <h2 className="mb-3 text-[18px] font-bold tracking-[-0.025em] text-foreground">{t("market.detail.whatsInside")}</h2>
              <div className="divide-y divide-[var(--pmk-rule)] overflow-hidden rounded-[var(--et-r-lg)] bg-[var(--phone-surface)]">
                {courseParts.map((x, i) => (
                  <div key={i} className="flex items-center gap-3 px-4 py-3 text-[14.5px]">
                    <span className="text-[12.5px] font-semibold text-muted-foreground tabular-nums">{i + 1}</span>
                    <span className="min-w-0 flex-1 text-foreground">{x}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
          {deckTypes.length > 0 && (
            <section className="mx-4 border-b border-[var(--pmk-rule)] py-5">
              <h2 className="mb-3 text-[18px] font-bold tracking-[-0.025em] text-foreground">{t("market.detail.comesWithTypes", { count: deckTypes.length, n: fmtNumber(deckTypes.length) })}</h2>
              <div className="flex flex-wrap gap-2">
                {deckTypes.map((ty) => {
                  const m = all.find((x) => x.kind === "type" && (x.summary as any).types?.[0]?.id === ty.id);
                  return m ? (
                    <button
                      key={ty.id}
                      type="button"
                      onClick={() => onOpen(m)}
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--phone-wash)] px-3.5 py-1.5 text-[13.5px] font-semibold text-foreground active:scale-95"
                    >
                      <span>{ty.name}</span>
                      <ChevronRight className="size-3.5 text-muted-foreground" />
                    </button>
                  ) : (
                    <span key={ty.id} className="rounded-full bg-[var(--phone-wash)] px-3.5 py-1.5 text-[13.5px] font-medium text-foreground">
                      {ty.name}
                    </span>
                  );
                })}
              </div>
            </section>
          )}
          {pluginPerms.length > 0 && (
            <section className="mx-4 border-b border-[var(--pmk-rule)] py-5">
              <h2 className="mb-3 text-[18px] font-bold tracking-[-0.025em] text-foreground">{t("market.detail.permissions")}</h2>
              <div className="flex flex-wrap gap-2">
                {pluginPerms.map((perm) => (
                  <span key={perm} className="rounded-full bg-[var(--phone-wash)] px-3.5 py-1.5 font-mono text-[12.5px] text-foreground/90">
                    {perm}
                  </span>
                ))}
              </div>
            </section>
          )}
          {entry.kind === "type" && typePreview && (
            <section className="mx-4 border-b border-[var(--pmk-rule)] py-5">
              <h2 className="mb-3 text-[18px] font-bold tracking-[-0.025em] text-foreground">{t("market.action.tryIt")}</h2>
              {typePreview}
            </section>
          )}
        </>
      }
      ratingsSection={
        <section className="mx-4 border-b border-[var(--pmk-rule)] py-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[18px] font-bold tracking-[-0.025em] text-foreground">{t("market.phone.ratingsAndFeedback")}</h2>
              <p className="mt-0.5 text-[13px] text-muted-foreground">
                {share
                  ? t("market.phone.positiveSummary", { share, votes: t("market.social.votes", { count: totalVotes, n: fmtNumber(totalVotes) }) })
                  : t("market.phone.rateFirst")}
              </p>
            </div>
            <Votes k={sKey} stats={stats} setStats={setStats} signedIn={signedIn} />
          </div>
          <Comments
            k={sKey}
            signedIn={signedIn}
            stats={stats}
            setStats={setStats}
          />
        </section>
      }
      infoRows={infoRows}
      sourceUrl={repo ? `https://github.com/${repo}/blob/main/${entry.path}` : null}
      entryKey={sKey}
      authorToHide={authorToHide}
      authorHidden={authorHidden}
      onHideAuthor={onHideAuthor}
      onShowAuthor={onShowAuthor}
      notice={notice}
      onBack={onBack}
    />
  );
}

// ============================================================================
// PAID ENTRY DETAIL (APP STORE LAYOUT)
// ============================================================================

export function PhonePaidEntryDetail({
  entry,
  signedIn,
  notice,
  authorToHide,
  authorHidden,
  onHideAuthor,
  onShowAuthor,
  onBack,
  onChanged,
}: {
  entry: PaidEntry;
  signedIn: boolean;
  notice?: React.ReactNode;
  authorToHide?: string | null;
  authorHidden?: boolean;
  onHideAuthor?(): void;
  onShowAuthor?(): void;
  onBack(): void;
  onChanged(): void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<null | "buy" | "install" | "restore">(null);
  const [apple, setApple] = useState<AppleDeck | null>(null);
  const [shots, setShots] = useState<string[]>([]);
  const sKey = `paid/${entry.listing}`;
  const [stats, setStats] = useEntryStats(sKey);

  useEffect(() => {
    let live = true;
    api.paidMedia(entry.id).then((r) => live && setShots(r.media)).catch(() => {});
    return () => {
      live = false;
    };
  }, [entry.id]);

  useEffect(() => {
    if (canShowPurchases() || entry.owned) return;
    let live = true;
    appleDecks()
      .then((ds) => live && setApple(ds.find((d) => d.listing === entry.listing && d.product) ?? null))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [entry.listing, entry.owned, signedIn]);

  const restorePurchases = async () => {
    if (!signedIn) {
      toast(t("market.paid.restoreSignIn"));
      navigate("/settings#account");
      return;
    }
    setBusy("restore");
    try {
      const r = await restore();
      if (r.cancelled) return;
      if (r.restoredDecks > 0) {
        haptic("success");
        toast.success(t("sync.plans.restore.decksRestored", { count: r.restoredDecks, n: fmtNumber(r.restoredDecks) }));
        onChanged();
      } else if (r.active) {
        haptic("success");
        toast.success(t("sync.plans.toast.active"));
        onChanged();
      } else if (r.errors.length) {
        haptic("error");
        toast.error(t("sync.plans.error.restore"), { description: r.errors[0] });
      } else {
        toast(t("market.paid.restoreNone"));
      }
    } catch (e) {
      haptic("error");
      toast.error(t("sync.plans.error.restore"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const buyInApp = async () => {
    if (!apple) return;
    if (!signedIn) return navigate("/settings#account");
    setBusy("buy");
    try {
      const r = await buyDeck(apple.productId);
      if (r.status === "purchased") {
        haptic("success");
        toast.success(t("market.paid.purchasedToast", { name: entry.name }), { description: t("market.paid.purchasedToastDesc") });
        onChanged();
      } else if (r.status === "pending") {
        toast(t("market.paid.pendingToast"), { description: t("market.paid.pendingToastDesc") });
      }
    } catch (e) {
      haptic("error");
      toast.error(t("market.paid.purchaseFailed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const buyWeb = async () => {
    if (!signedIn) return navigate("/settings#account");
    setBusy("buy");
    try {
      const { url, opened } = await openOutsideAsync(async () => (await account.buy(entry.listing)).url);
      toast(opened ? t("market.paid.checkoutOpened") : t("market.paid.checkoutOpenPrompt"), {
        description: t("market.paid.checkoutDesc"),
        action: { label: t("market.paid.openCheckout"), onClick: () => openOutside(url) },
      });
    } catch (e) {
      haptic("error");
      toast.error(t("market.paid.startPurchaseFailed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const install = async () => {
    setBusy("install");
    try {
      const r = await account.install(entry.listing, true);
      haptic("success");
      toast.success(
        r.result === "unchanged"
          ? t("market.paid.alreadyLatest")
          : r.result === "updated"
            ? t("market.toast.updatedEntry", { name: entry.name })
            : t("market.toast.installedEntry", { name: entry.name }),
      );
      onChanged();
    } catch (e) {
      haptic("error");
      toast.error(t("market.toast.installFailed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const s = entry.summary ?? {};
  const n = s.items ?? 0;
  const parts: string[] = partsOf(s.decks ?? []);
  const isOfficialEntry = isOfficial(entry.author, entry.soldBy);
  const item: PhoneMarketItem = { paid: true, key: sKey, e: entry };

  const pillCls =
    "pmk-pill-primary inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-6 text-[14.5px] font-bold transition-transform active:scale-95 disabled:opacity-55";
  const secCls =
    "pmk-pill-surface inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-5 text-[14px] font-semibold transition-transform active:scale-95 disabled:opacity-55";

  let primaryCta: React.ReactNode = null;
  let secondaryCta: React.ReactNode = null;
  let compactCta: React.ReactNode = null;

  if (entry.owned) {
    primaryCta =
      entry.installed === "installed" ? (
        <button type="button" onClick={() => navigate("/?library=1")} className={secCls}>
          {t("market.action.open")}
        </button>
      ) : (
        <button
          type="button"
          disabled={!!busy}
          onClick={() => void install()}
          className={pillCls}
        >
          {busy === "install" ? <Loader2 className="size-4 animate-spin" /> : entry.installed === "update" ? t("market.action.update") : t("market.action.install")}
        </button>
      );
    compactCta = primaryCta;
  } else if (apple?.product) {
    primaryCta = (
      <button
        type="button"
        disabled={!!busy}
        onClick={() => void buyInApp()}
        className={pillCls}
        data-buy-in-app
      >
        {busy === "buy" ? <Loader2 className="size-4 animate-spin" /> : <ShoppingBag className="size-3.5" />}
        {signedIn ? apple.product.displayPrice : t("market.paid.signInToBuy")}
      </button>
    );
    if (isIOSApp()) {
      secondaryCta = (
        <button
          type="button"
          disabled={!!busy}
          onClick={() => void restorePurchases()}
          className={secCls}
          data-restore-purchases
        >
          {busy === "restore" && <Loader2 className="size-3.5 animate-spin" />}
          {t("sync.plans.restorePurchases")}
        </button>
      );
    }
    compactCta = (
      <button
        type="button"
        disabled={!!busy}
        onClick={() => void buyInApp()}
        className="pmk-pill-primary inline-flex h-[34px] items-center gap-1.5 rounded-full px-4 text-[13.5px] font-bold active:scale-95 disabled:opacity-55"
      >
        {busy === "buy" ? <Loader2 className="size-3.5 animate-spin" /> : null}
        {signedIn ? apple.product.displayPrice : t("market.action.signIn")}
      </button>
    );
  } else if (canShowPurchases()) {
    primaryCta = (
      <button
        type="button"
        disabled={!!busy}
        onClick={() => void buyWeb()}
        className={pillCls}
        data-buy
      >
        {busy === "buy" ? <Loader2 className="size-4 animate-spin" /> : money(entry.price, entry.currency)}
      </button>
    );
    compactCta = primaryCta;
  } else if (isIOSApp()) {
    primaryCta = (
      <button
        type="button"
        disabled={!!busy}
        onClick={() => void restorePurchases()}
        className={secCls}
        data-restore-purchases
      >
        {busy === "restore" && <Loader2 className="size-3.5 animate-spin" />}
        {t("sync.plans.restorePurchases")}
      </button>
    );
  }

  const share = approval(stats);
  const totalVotes = (stats?.likes ?? 0) + (stats?.dislikes ?? 0);
  const metrics: DetailMetric[] = [
    { key: "cards", top: t("market.detail.cardsLabel", { count: n }), value: fmtNumber(n), sub: t("market.kind.deck") },
    { key: "size", top: t("market.detail.size"), value: formatBytes(entry.bytes), sub: `v${entry.version}` },
    {
      key: "rating",
      top: totalVotes ? t("market.social.votes", { count: totalVotes, n: compact(totalVotes) }) : t("market.phone.ratings"),
      value: share ? (
        <>
          <ThumbsUp className="size-4 text-foreground" strokeWidth={2.2} />
          <span>{share}</span>
        </>
      ) : (
        "—"
      ),
      sub: totalVotes ? t("market.phone.approval") : t("market.social.noVotesYet"),
    },
  ];

  const paidSlides: PhonePreviewSlide[] = useMemo(() => {
    const out: PhonePreviewSlide[] = [];
    const deviceShots = mediaForDevice(shots);
    if (deviceShots.length === 0 && entry.cover) {
      out.push({ kind: "image", src: entry.cover, own: false });
    }
    for (const i of deviceShots) {
      const src = api.paidMediaUrl(entry.id, i);
      if (/\.(mp4|webm)$/.test(shots[i])) out.push({ kind: "video", src });
      else out.push({ kind: "image", src, own: true });
    }
    return out;
  }, [entry.cover, entry.id, shots]);

  return (
    <PhoneDetailShell
      item={item}
      title={entry.name}
      subtitle={isOfficialEntry ? "Etude" : t("market.detail.by", { author: entry.author })}
      aboutHeading={t("market.detail.aboutDeck")}
      officialBadge={isOfficialEntry}
      heroMedia={entry.cover ? <MarketCover src={entry.cover} own={false} className="size-full object-cover object-center" /> : undefined}
      primaryCta={primaryCta}
      secondaryCta={secondaryCta}
      compactCta={compactCta}
      metrics={metrics}
      previewSection={paidSlides.length > 0 ? <PhonePreviewGallery name={entry.name} slides={paidSlides} /> : undefined}
      description={entry.description}
      extraSections={
        <>
          {parts.length > 1 && <WhatsInsideChips key={sKey} title={t("market.detail.whatsInside")} items={parts} />}
          <PhonePaidSampleCards preview={entry.preview} />
        </>
      }
      ratingsSection={
        <section className="mx-4 border-b border-[var(--pmk-rule)] py-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[18px] font-bold tracking-[-0.025em] text-foreground">{t("market.phone.ratingsAndFeedback")}</h2>
              <p className="mt-0.5 text-[13px] text-muted-foreground">
                {share
                  ? t("market.phone.positiveSummary", { share, votes: t("market.social.votes", { count: totalVotes, n: fmtNumber(totalVotes) }) })
                  : t("market.phone.rateFirst")}
              </p>
            </div>
            <Votes k={sKey} stats={stats} setStats={setStats} signedIn={signedIn} />
          </div>
          <Comments
            k={sKey}
            signedIn={signedIn}
            stats={stats}
            setStats={setStats}
          />
        </section>
      }
      infoRows={[
        { label: t("market.phone.creator"), value: isOfficialEntry ? "Etude" : entry.author },
        { label: t("market.detail.version"), value: `v${entry.version}` },
        ...(entry.updated ? [{ label: t("market.detail.updated"), value: niceDate(entry.updated) }] : []),
        { label: t("market.phone.category"), value: t("market.kind.deck") },
        { label: t("market.detail.cardsLabel", { count: n }), value: fmtNumber(n) },
        { label: t("market.detail.updates"), value: t("market.detail.included") },
        { label: t("market.detail.size"), value: formatBytes(entry.bytes) },
        { label: t("market.phone.compatibility"), value: t(isIOSApp() ? "market.phone.compatibilityApple" : "market.phone.compatibilityAll") },
        { label: t("market.detail.age"), value: <span data-age-rating>13+</span> },
        ...(entry.owned
          ? [{ label: t("market.phone.status"), value: <span className="inline-flex items-center gap-1 text-foreground"><BadgeCheck className="size-4" />{t("market.state.owned")}</span> }]
          : apple?.product
            ? [{ label: t("market.phone.price"), value: apple.product.displayPrice }]
            : canShowPurchases()
              ? [{ label: t("market.phone.price"), value: money(entry.price, entry.currency) }]
              : []),
      ]}
      entryKey={sKey}
      authorToHide={authorToHide}
      authorHidden={authorHidden}
      onHideAuthor={onHideAuthor}
      onShowAuthor={onShowAuthor}
      notice={notice}
      onBack={onBack}
    />
  );
}

// ============================================================================
// COMING SOON DETAIL (APP STORE LAYOUT)
// ============================================================================

export function PhoneSoonEntryDetail({ entry, onBack }: { entry: PhoneSoonItem; onBack(): void }) {
  const { t } = useI18n();
  const item: PhoneMarketAnyItem = { paid: false, soon: true, key: `soon/${entry.id}`, e: entry };
  const metrics: DetailMetric[] = [
    ...entry.facts.slice(0, 2).map((f, i) => ({
      key: `fact-${i}`,
      top: f.label.toUpperCase(),
      value: f.value,
      sub: t("market.phone.planned"),
    })),
    { key: "age", top: t("market.detail.age"), value: <span data-age-rating>13+</span>, sub: t("market.phone.years") },
  ];

  const soonSlides: PhonePreviewSlide[] = useMemo(() => {
    const out: PhonePreviewSlide[] = [];
    const deviceMedia = mediaForDevice(entry.media);
    if (deviceMedia.length === 0 && entry.cover) {
      out.push({ kind: "image", src: api.comingSoonUrl(entry.id, "cover"), own: true });
    }
    for (const i of deviceMedia) {
      const src = api.comingSoonUrl(entry.id, i);
      if (/\.(mp4|webm)$/.test(entry.media[i])) out.push({ kind: "video", src });
      else out.push({ kind: "image", src, own: true });
    }
    return out;
  }, [entry.cover, entry.id, entry.media]);

  return (
    <PhoneDetailShell
      item={item}
      title={entry.name}
      subtitle="Etude"
      aboutHeading={t("market.detail.aboutDeck")}
      officialBadge
      heroMedia={
        entry.cover ? (
          <MarketCover src={api.comingSoonUrl(entry.id, "cover")} className="size-full object-cover object-center" />
        ) : undefined
      }
      primaryCta={
        <span className="inline-flex h-[34px] items-center gap-1.5 rounded-full bg-[var(--phone-wash)] px-4 text-[14px] font-semibold text-muted-foreground">
          <Hourglass className="size-3.5" /> {t("market.soon.badge")}
        </span>
      }
      metrics={metrics}
      previewSection={soonSlides.length > 0 ? <PhonePreviewGallery name={entry.name} slides={soonSlides} /> : undefined}
      description={entry.description || entry.tagline || t("market.soon.detailMessage")}
      extraSections={
        entry.parts.length > 0 ? (
          <WhatsInsideChips key={`soon/${entry.id}`} title={t("market.detail.whatsInside")} items={entry.parts} />
        ) : undefined
      }
      infoRows={[
        { label: t("market.phone.creator"), value: "Etude" },
        { label: t("market.phone.status"), value: t("market.soon.badge") },
        { label: t("market.phone.compatibility"), value: t(isIOSApp() ? "market.phone.compatibilityApple" : "market.phone.compatibilityAll") },
        { label: t("market.detail.age"), value: "13+" },
      ]}
      entryKey={`soon/${entry.id}`}
      onBack={onBack}
    />
  );
}
