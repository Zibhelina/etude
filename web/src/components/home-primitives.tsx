// Medium-authentic v2 primitives for Etude Home (open canvas first, max 1 filled surface per screen).
// Pure editorial typography, static bundled artwork, and crisp hairline rules.
import type { ReactNode } from "react";
import { AlertCircle, Check, ChevronRight, Sparkles, Sunrise } from "lucide-react";
import { artUrl, parseDeckIcon } from "@/lib/deck-icons";
import { useI18n } from "@/lib/i18n";
import type { HomeDeckRow, HomeRecentItem, HomeSummary, HomeUpcomingItem } from "@/lib/home";
import { cn } from "@/lib/utils";

/** Compact 9px FSRS state shape mark (color never alone). */
export function HomeMark({ kind }: { kind: "new" | "learn" | "review" }) {
  if (kind === "new") {
    return (
      <svg width="9" height="9" viewBox="0 0 10 10" className="shrink-0 text-new" aria-hidden="true">
        <circle cx="5" cy="5" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.9" />
      </svg>
    );
  }
  if (kind === "learn") {
    return (
      <svg width="9" height="9" viewBox="0 0 10 10" className="shrink-0 text-learn" aria-hidden="true">
        <circle cx="5" cy="5" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M5 1.4A3.6 3.6 0 0 1 5 8.6Z" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg width="9" height="9" viewBox="0 0 10 10" className="shrink-0 text-review" aria-hidden="true">
      <circle cx="5" cy="5" r="4.2" fill="currentColor" />
    </svg>
  );
}

/** Inline separated FSRS state breakdown (review / learning / new). */
export function HomeBreakdown({ review, learning, news }: { review: number; learning: number; news: number }) {
  const { t, fmtNumber } = useI18n();
  return (
    <div className="home-breakdown">
      <span className="home-bk">
        <HomeMark kind="review" />
        <b>{fmtNumber(review)}</b>
        {t("home.hero.dueLabel")}
      </span>
      <span className="home-bk">
        <HomeMark kind="learn" />
        <b>{fmtNumber(learning)}</b>
        {t("home.hero.learningLabel")}
      </span>
      <span className="home-bk">
        <HomeMark kind="new" />
        <b>{fmtNumber(news)}</b>
        {t("home.hero.newLabel")}
      </span>
    </div>
  );
}

/** Quiet 48px circular hairline emblem (Check in caught_up, Sunrise in returning, AlertCircle in error). */
export function HomeEmblem({ kind, className }: { kind: "check" | "sunrise" | "error"; className?: string }) {
  return (
    <span
      className={cn(
        "home-emblem",
        kind === "check" && "text-review",
        kind === "sunrise" && "text-muted-foreground",
        kind === "error" && "text-destructive",
        className,
      )}
      aria-hidden="true"
    >
      {kind === "check" ? (
        <Check className="size-5" strokeWidth={2.2} />
      ) : kind === "sunrise" ? (
        <Sunrise className="size-5" strokeWidth={1.8} />
      ) : (
        <AlertCircle className="size-5" strokeWidth={1.8} />
      )}
    </span>
  );
}

/** Small 24px deck glyph for hairline list rows (art image, emoji, or monochrome fallback dot). */
function DeckRowGlyph({ icon }: { icon: string | null }) {
  const parsed = parseDeckIcon(icon);
  if (parsed?.kind === "art") {
    return <img src={parsed.src} alt="" className="size-6 shrink-0 object-contain" draggable={false} />;
  }
  if (parsed?.kind === "media") {
    return <img src={parsed.src} alt="" className="size-6 shrink-0 rounded-[5px] object-cover" draggable={false} />;
  }
  if (parsed?.kind === "emoji") {
    return <span className="grid size-6 shrink-0 place-items-center text-[17px] leading-none" aria-hidden="true">{parsed.emoji}</span>;
  }
  const fallback = artUrl("cards");
  if (fallback) {
    return <img src={fallback} alt="" className="size-6 shrink-0 object-contain opacity-90" draggable={false} />;
  }
  return <span className="grid size-6 shrink-0 place-items-center"><span className="size-2 rounded-full bg-muted-foreground/45" /></span>;
}

/** Open hairline list for decks (`Up next`, `Your warm-up`, `Tomorrow`). */
export function HomeOpenList({
  decks,
  onSelect,
  footnote,
}: {
  decks: HomeDeckRow[];
  onSelect(deck: HomeDeckRow): void;
  footnote?: string | null;
}) {
  const { fmtNumber } = useI18n();
  if (!decks.length) return null;
  return (
    <div>
      <ul className="home-olist">
        {decks.map((d) => (
          <li key={d.id}>
            <button type="button" className="home-orow" onClick={() => onSelect(d)}>
              <DeckRowGlyph icon={d.icon} />
              <span className="home-orow-t">{d.leaf}</span>
              <span className="home-orow-n tabular-nums">{fmtNumber(d.due)}</span>
            </button>
          </li>
        ))}
      </ul>
      {footnote && <p className="home-ofoot">{footnote}</p>}
    </div>
  );
}

/** Formats a relative edited timestamp using localized strings (zero raw toLocale* calls). */
export function useRelativeEdited() {
  const { t, fmtNumber, fmtDate } = useI18n();
  return (iso: string): string => {
    const ms = Date.now() - Date.parse(iso);
    if (!Number.isFinite(ms) || ms < 0) return t("home.time.justNow");
    const mins = Math.floor(ms / 60_000);
    if (mins < 2) return t("home.time.justNow");
    if (mins < 60) return t("home.time.editedMinutesAgo", { n: fmtNumber(mins) });
    const hours = Math.floor(mins / 60);
    if (hours < 24) return t("home.time.editedHoursAgo", { n: fmtNumber(hours) });
    const days = Math.floor(hours / 24);
    if (days === 1) return t("home.time.editedYesterday");
    if (days < 7) return t("home.time.editedDaysAgo", { n: fmtNumber(days) });
    return fmtDate(iso, { month: "short", day: "numeric" });
  };
}

/**
 * Physical paper sheet for a Markdown note (the ONE filled elevated surface on active states).
 * Dim paper at night, white paper with warm shadow in light mode.
 */
export function HomeNoteSheet({
  item,
  width = 172,
  height = 206,
  onOpen,
}: {
  item: Extract<HomeRecentItem, { kind: "page" }>;
  width?: number;
  height?: number;
  onOpen(): void;
}) {
  const formatEdited = useRelativeEdited();
  const heading = item.heading || item.title;
  return (
    <button type="button" className="home-obj" style={{ width }} onClick={onOpen} data-home-surface="sheet">
      <span className="home-sheet" style={{ height }}>
        <span className="home-sheet-h">{heading}</span>
        {item.excerpt && <span className="home-sheet-p">{item.excerpt}</span>}
        {item.mathPreview && <span className="home-sheet-m">{item.mathPreview}</span>}
        <span className="home-sheet-lines" aria-hidden="true">
          <i style={{ width: "94%" }} />
          <i style={{ width: "81%" }} />
          <i style={{ width: "88%" }} />
          <i style={{ width: "52%" }} />
        </span>
      </span>
      <span className="home-obj-t">{item.title}</span>
      <span className="home-obj-s">{formatEdited(item.updatedAt)}</span>
    </button>
  );
}

/** Miniature page sheet with subtle folded corner for a PDF note (shares the single sheet budget). */
export function HomePdfSheet({
  item,
  width = 172,
  height = 206,
  onOpen,
}: {
  item: Extract<HomeRecentItem, { kind: "pdf" }>;
  width?: number;
  height?: number;
  onOpen(): void;
}) {
  const { t, fmtNumber } = useI18n();
  const pageTag = item.totalPages
    ? t("home.notebook.pdfPageOf", { current: fmtNumber(item.currentPage), total: fmtNumber(item.totalPages) })
    : t("home.notebook.pdfPage", { current: fmtNumber(item.currentPage) });
  return (
    <button type="button" className="home-obj" style={{ width }} onClick={onOpen} data-home-surface="sheet">
      <span className="home-sheet home-sheet-pdf" style={{ height }}>
        <span className="home-sheet-tag tabular-nums">{pageTag}</span>
        <span className="home-sheet-h mt-2">{item.title}</span>
        <span className="home-sheet-lines mt-3" aria-hidden="true">
          <i style={{ width: "90%" }} />
          <i style={{ width: "96%" }} />
          <i style={{ width: "78%" }} />
          <i style={{ width: "92%" }} />
          <i style={{ width: "64%" }} />
        </span>
      </span>
      <span className="home-obj-t">{item.title}</span>
      <span className="home-obj-s">PDF · {pageTag}</span>
    </button>
  );
}

/** Edgeless dot-grid sketch with elliptical fade mask and static monochrome SVG wireframe for a Canvas. */
export function HomeCanvasSketch({
  item,
  width = 236,
  height = 206,
  onOpen,
}: {
  item: Extract<HomeRecentItem, { kind: "canvas" }>;
  width?: number;
  height?: number;
  onOpen(): void;
}) {
  const { t, fmtNumber } = useI18n();
  const svgW = Math.round(width * 0.78);
  const svgH = Math.round(svgW * 0.64);
  return (
    <button type="button" className="home-obj" style={{ width }} onClick={onOpen}>
      <span className="home-sketch" style={{ height }}>
        <svg
          width={svgW}
          height={svgH}
          viewBox="0 0 150 96"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M13 38.5c0-3 1.4-4.6 4.2-4.6h22.6c2.8.1 4.1 1.6 4.2 4.5v12.4c-.1 2.9-1.5 4.3-4.3 4.3H17.4c-2.9 0-4.4-1.5-4.4-4.4Z" />
          <path d="M62 15.3c.1-2.7 1.5-4 4.2-4.1h20.9c2.7.1 4.1 1.5 4.1 4.2v9.2c0 2.7-1.5 4.1-4.2 4.1H66.2c-2.7 0-4.2-1.4-4.2-4.2Z" />
          <path d="M62 67.5c0-2.8 1.4-4.2 4.3-4.2h20.7c2.8 0 4.2 1.4 4.2 4.2v9.1c0 2.8-1.4 4.2-4.2 4.2H66.3c-2.9 0-4.3-1.4-4.3-4.2Z" />
          <circle cx="124" cy="45" r="13.5" />
          <path d="M44 41c6-6 10-14 17-19" />
          <path d="M56.5 20.6 61.4 21.9 59.4 26.4" />
          <path d="M44 49c6 6 10 12 17 17.5" />
          <path d="M59.8 62 61.4 66.9 56.7 67.6" />
          <path d="M91 21c10 3 18 10 21.5 17" />
          <path d="M108.6 36.7 112.6 38.6 113.4 34" />
          <path d="M91 72c10-3 18-10 21.5-16" strokeDasharray="3 3.5" />
          <path d="M20 44.8h17M20 49h11" opacity="0.55" />
          <path d="M118.5 45h11" opacity="0.55" />
        </svg>
      </span>
      <span className="home-obj-t">{item.title}</span>
      <span className="home-obj-s">{t("home.notebook.canvasItems", { count: item.itemCount, n: fmtNumber(item.itemCount) })}</span>
    </button>
  );
}

/** Quiet italic Ask whisper directly on canvas (zero chat bubble box). */
export function HomeAskWhisper({
  item,
  onOpen,
}: {
  item: Extract<HomeRecentItem, { kind: "chat" }>;
  onOpen(): void;
}) {
  const { t, fmtNumber } = useI18n();
  const formatEdited = useRelativeEdited();
  const metaParts = [item.title];
  if (item.createdCardsCount && item.createdCardsCount > 0) {
    metaParts.push(t("home.ask.madeCardsToday", { count: item.createdCardsCount, n: fmtNumber(item.createdCardsCount) }));
  } else {
    metaParts.push(formatEdited(item.updatedAt));
  }
  return (
    <button type="button" className="home-whisper" onClick={onOpen}>
      <span className="home-whisper-k">
        <Sparkles className="size-3.5 text-primary" strokeWidth={1.9} aria-hidden="true" />
        {t("home.ask.lastConversation")}
      </span>
      <span className="home-whisper-q">“{item.preview}”</span>
      <span className="home-whisper-m">{metaParts.join(" · ")}</span>
    </button>
  );
}

/** Calendar timeline directly on canvas (weekday + large day numeral gutter, hairlines between rows). */
export function HomeTimeline({
  items,
  onOpen,
}: {
  items: HomeUpcomingItem[];
  onOpen(item: HomeUpcomingItem): void;
}) {
  const { t, fmtDate, fmtNumber } = useI18n();
  if (!items.length) return null;

  const dayLabel = (daysUntil: number, date: string) => {
    if (daysUntil === 0) return t("home.upcoming.today");
    if (daysUntil === 1) return t("home.upcoming.tomorrow");
    return fmtDate(`${date}T12:00:00`, { weekday: "long" });
  };

  return (
    <ul className="home-tl">
      {items.map((item) => {
        const dt = new Date(`${item.date}T12:00:00`);
        const wd = fmtDate(dt, { weekday: "short" }).replace(/\.$/, "");
        const day = item.date.slice(8, 10).replace(/^0/, "");
        const warn = item.kind === "exam" && item.daysUntil <= 3 && item.unseen > 0;
        const sub =
          item.kind === "exam"
            ? item.unseen > 0
              ? `${dayLabel(item.daysUntil, item.date)} · ${t("home.upcoming.unseenCards", { count: item.unseen, n: fmtNumber(item.unseen) })}`
              : `${dayLabel(item.daysUntil, item.date)} · ${t("home.upcoming.cardsTotal", { count: item.cards, n: fmtNumber(item.cards) })}`
            : item.kind === "event"
              ? item.timeLabel
                ? `${item.timeLabel} · ${item.calendarName}`
                : `${dayLabel(item.daysUntil, item.date)} · ${item.calendarName}`
              : t("home.upcoming.boardMeta", { board: item.boardTitle });

        return (
          <li key={item.id}>
            <button type="button" className="home-tl-row" onClick={() => onOpen(item)}>
              <span className="home-tl-date">
                <span className="home-tl-wd">{wd}</span>
                <span className="home-tl-day tabular-nums">{day}</span>
              </span>
              <span className="min-w-0">
                <span className="home-tl-t">
                  {warn && <span className="home-warn-dot" aria-hidden="true" />}
                  <span>{item.title}</span>
                </span>
                <span className="home-tl-s">{sub}</span>
              </span>
              {item.kind === "exam" ? (
                <span className="home-tl-a">{t("home.upcoming.practice")}</span>
              ) : (
                <span className="home-tl-src">
                  {item.kind === "event" ? t("home.upcoming.sourceEvent") : t("home.upcoming.sourceTask")}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export interface HomePathRow {
  id: string;
  icon: ReactNode;
  title: string;
  description: string;
  onClick(): void;
}

/** Settings-style open hairline rows for Day-0 pathways and unactivated pillars. */
export function HomePathList({ rows }: { rows: HomePathRow[] }) {
  if (!rows.length) return null;
  return (
    <ul className="home-paths">
      {rows.map((row) => (
        <li key={row.id}>
          <button type="button" className="home-path" onClick={row.onClick}>
            <span className="home-path-ic">{row.icon}</span>
            <span className="min-w-0">
              <span className="home-path-t">{row.title}</span>
              <span className="home-path-d">{row.description}</span>
            </span>
            <ChevronRight className="home-path-ch size-4" strokeWidth={2} aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Static schematic SVG glyph for each Day-0 Showcase cell (zero iframes). */
function ShowcaseGlyph({ kind }: { kind: "3d" | "chess" | "piano" | "code" | "map" | "draw" }) {
  return (
    <svg
      width="42"
      height="32"
      viewBox="0 0 42 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-foreground"
      aria-hidden="true"
    >
      {kind === "3d" && (
        <>
          <polygon points="21,3 33,10 33,22 21,29 9,22 9,10" opacity="0.88" />
          <path d="M21 3v13l12-6M21 16 9 10M21 16v13" opacity="0.48" />
          <circle cx="21" cy="16" r="2.2" fill="var(--primary)" stroke="none" />
        </>
      )}
      {kind === "chess" && (
        <>
          <rect x="9" y="4" width="24" height="24" rx="2" opacity="0.75" />
          <rect x="15" y="4" width="6" height="6" fill="currentColor" opacity="0.16" stroke="none" />
          <rect x="27" y="4" width="6" height="6" fill="currentColor" opacity="0.16" stroke="none" />
          <rect x="9" y="10" width="6" height="6" fill="currentColor" opacity="0.16" stroke="none" />
          <rect x="21" y="10" width="6" height="6" fill="var(--primary)" opacity="0.32" stroke="none" />
          <rect x="15" y="16" width="6" height="6" fill="currentColor" opacity="0.16" stroke="none" />
          <rect x="27" y="16" width="6" height="6" fill="currentColor" opacity="0.16" stroke="none" />
          <rect x="9" y="22" width="6" height="6" fill="currentColor" opacity="0.16" stroke="none" />
          <rect x="21" y="22" width="6" height="6" fill="currentColor" opacity="0.16" stroke="none" />
        </>
      )}
      {kind === "piano" && (
        <>
          <rect x="5" y="6" width="32" height="20" rx="2.5" opacity="0.78" />
          <path d="M11.4 6v20M17.8 6v20M24.2 6v20M30.6 6v20" opacity="0.32" />
          <rect x="9.6" y="6" width="3.6" height="11" rx="0.8" fill="currentColor" stroke="none" opacity="0.82" />
          <rect x="16" y="6" width="3.6" height="11" rx="0.8" fill="currentColor" stroke="none" opacity="0.82" />
          <rect x="28.8" y="6" width="3.6" height="11" rx="0.8" fill="currentColor" stroke="none" opacity="0.82" />
          <circle cx="14.6" cy="21.5" r="2" fill="var(--primary)" stroke="none" />
          <circle cx="21" cy="21.5" r="2" fill="var(--primary)" stroke="none" />
        </>
      )}
      {kind === "code" && (
        <>
          <rect x="5" y="5" width="32" height="22" rx="3" opacity="0.45" />
          <path d="M10 12h6" stroke="var(--primary)" strokeWidth="1.7" />
          <path d="M19 12h9M12 16.5h14M10 21h9" opacity="0.72" />
          <circle cx="31" cy="21" r="2" fill="var(--review)" stroke="none" />
        </>
      )}
      {kind === "map" && (
        <>
          <path d="M6 12c4-4 10-4 15-1 5 3 10 2 15-2v12c-5 4-10 5-15 2-5-3-11-3-15 1V12Z" opacity="0.58" />
          <path d="M21 11v12" opacity="0.28" />
          <circle cx="26.5" cy="15.5" r="3" fill="var(--primary)" stroke="none" />
          <circle cx="26.5" cy="15.5" r="5.5" stroke="var(--primary)" opacity="0.4" strokeWidth="1.1" />
        </>
      )}
      {kind === "draw" && (
        <>
          <path d="M8 23c4-11 10-14 14-6 3 6 8 5 12-6" stroke="var(--primary)" strokeWidth="1.7" />
          <circle cx="8" cy="23" r="1.8" fill="currentColor" stroke="none" />
          <circle cx="34" cy="11" r="1.8" fill="currentColor" stroke="none" />
          <path d="M18 11l6-3" opacity="0.45" strokeDasharray="2 2" />
        </>
      )}
    </svg>
  );
}

/** Tactile Day-0 Showcase Ribbon (the ONE filled surface on Day 0). */
export function HomeShowcaseRibbon({ onLaunch, busy }: { onLaunch(): void; busy?: boolean }) {
  const { t } = useI18n();
  const tiles: { kind: "3d" | "chess" | "piano" | "code" | "map" | "draw"; key: string }[] = [
    { kind: "3d", key: "home.blank.tile3d" },
    { kind: "chess", key: "home.blank.tileChess" },
    { kind: "piano", key: "home.blank.tilePiano" },
    { kind: "code", key: "home.blank.tileCode" },
    { kind: "map", key: "home.blank.tileMap" },
    { kind: "draw", key: "home.blank.tileDraw" },
  ];
  return (
    <div className="home-ribbon" data-home-surface="ribbon">
      {tiles.map((tile) => (
        <button key={tile.kind} type="button" className="home-rb-cell" disabled={busy} onClick={onLaunch}>
          <ShowcaseGlyph kind={tile.kind} />
          <span>{t(tile.key)}</span>
        </button>
      ))}
      <button type="button" className="home-rb-cell home-rb-more" disabled={busy} onClick={onLaunch}>
        <span>
          <b className="tabular-nums">+26</b>
          {t("home.blank.moreTypesInTour")}
        </span>
      </button>
    </div>
  );
}

const MARKET_ART_META: Record<"countries" | "periodic" | "morse" | "flippy", { art: string; tint: string; titleKey: string; hookKey: string }> = {
  countries: { art: "flags", tint: "#3f74d8", titleKey: "home.market.deck.countries.title", hookKey: "home.market.deck.countries.hook" },
  periodic: { art: "elements", tint: "#8b5cf6", titleKey: "home.market.deck.periodic.title", hookKey: "home.market.deck.periodic.hook" },
  morse: { art: "morse", tint: "#d98a3a", titleKey: "home.market.deck.morse.title", hookKey: "home.market.deck.morse.hook" },
  flippy: { art: "code", tint: "#c0569a", titleKey: "home.market.deck.flippy.title", hookKey: "home.market.deck.flippy.hook" },
};

/** Borderless cover shelf for the 4 verified 100% free Market decks (static bundled art, zero iframes). */
export function HomeCoverShelf({
  decks,
  installingSlug,
  onSelect,
  columns = 4,
}: {
  decks: HomeSummary["discovery"]["freeMarketDecks"];
  installingSlug: string | null;
  onSelect(deck: HomeSummary["discovery"]["freeMarketDecks"][number]): void;
  columns?: 3 | 4;
}) {
  const { t } = useI18n();
  return (
    <div className={cn("home-shelf", columns === 3 && "home-shelf-3")}>
      {decks.map((deck) => {
        const meta = MARKET_ART_META[deck.artKey];
        const title = t(meta.titleKey);
        const isInstalling = installingSlug === deck.slug;
        const src = deck.coverUrl || artUrl(meta.art);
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
            <span className="home-cover" style={{ "--tint": meta.tint } as React.CSSProperties}>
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

/** Exact v2 open-canvas loading skeleton (CLS = 0, zero giant hero card box). */
export function HomeLoadingSkeleton() {
  return (
    <div className="home-root" aria-busy="true">
      <div className="home-scroll">
        <div className="home-col">
          <div className="space-y-2">
            <div className="et-shimmer h-3.5 w-28 rounded-full" />
            <div className="et-shimmer h-6 w-52 rounded-md" />
          </div>
          <div className="home-row home-gap-hero">
            <div className="space-y-4">
              <div className="et-shimmer h-3.5 w-24 rounded-full" />
              <div className="et-shimmer h-[72px] w-[180px] rounded-xl" />
              <div className="et-shimmer h-4 w-56 rounded-full" />
              <div className="et-shimmer mt-4 h-[46px] w-[196px] rounded-full" />
            </div>
            <div className="space-y-3 pt-1">
              <div className="et-shimmer h-3.5 w-20 rounded-full" />
              <div className="et-shimmer h-11 w-full rounded-lg" />
              <div className="et-shimmer h-11 w-full rounded-lg" />
              <div className="et-shimmer h-11 w-full rounded-lg" />
            </div>
          </div>
          <div className="home-gap-sec">
            <div className="et-shimmer mb-3.5 h-3.5 w-28 rounded-full" />
            <div className="et-shimmer h-[206px] w-[172px] rounded-[4px]" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Clean open-canvas recovery block when GET /api/home fails unexpectedly. */
export function HomeErrorBlock({
  onRetry,
  onOpenLibrary,
  onOpenNotebook,
}: {
  onRetry(): void;
  onOpenLibrary(): void;
  onOpenNotebook(): void;
}) {
  const { t } = useI18n();
  return (
    <main className="home-root" aria-labelledby="home-error-heading">
      <div className="home-scroll">
        <div className="home-col pt-10">
          <HomeEmblem kind="error" className="mb-4" />
          <h1 id="home-error-heading" className="home-hero-h">
            {t("home.error.title")}
          </h1>
          <p className="home-hero-body">{t("home.error.body")}</p>
          <div className="home-acts">
            <button type="button" className="home-cta" onClick={onRetry}>
              {t("home.error.tryAgain")}
            </button>
            <button type="button" className="home-tact" onClick={onOpenLibrary}>
              {t("home.error.openLibrary")}
            </button>
            <button type="button" className="home-tact" onClick={onOpenNotebook}>
              {t("home.error.openNotebook")}
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
