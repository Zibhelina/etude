import { useState, type CSSProperties, type ReactNode } from "react";
import {
  AlertCircle, ArrowUpRight, AudioLines, Binary, ChevronRight, Download, FileText, FlaskConical,
  Folder, Globe2, MessageSquare, PenTool, Pin, SquareKanban,
} from "lucide-react";
import { artUrl, parseDeckIcon } from "@/lib/deck-icons";
import { useI18n } from "@/lib/i18n";
import type { HomeDeckRow, HomeRecentItem, HomeSummary, HomeUpcomingItem } from "@/lib/home";
import type { HomeNote } from "@/lib/home-notes";
import { cn } from "@/lib/utils";

export function HomeSection({ title, link, onOpen, children }: {
  title: string;
  link?: string;
  onOpen?: () => void;
  children: ReactNode;
}) {
  return (
    <section className="home-section" aria-label={title}>
      <div className="home-label">
        <h2>{title}</h2>
        {link && (
          <button type="button" className="home-link" onClick={onOpen}>
            {link}<ChevronRight size={14} aria-hidden="true" />
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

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
      {([
        ["review", review, t("home.hero.dueLabel")],
        ["learn", learning, t("home.hero.learningLabel")],
        ["new", news, t("home.hero.newLabel")],
      ] as const).map(([kind, count, label]) => count > 0 && (
        <span key={kind} className="home-bk">
          <HomeMark kind={kind} />
          <b>{fmtNumber(count)}</b>
          {label}
        </span>
      ))}
    </div>
  );
}

export function HomeProgress({ done, due }: { done: number; due: number }) {
  const { t, fmtNumber } = useI18n();
  const label = t("home.hero.reviewedToday", { count: done, n: fmtNumber(done) });
  return (
    <div className="home-progress" role="progressbar" aria-label={label} aria-valuenow={done} aria-valuemax={done + due}>
      <svg width="100" height="14" viewBox="0 0 100 14" aria-hidden="true">
        <path d="M0 7H100" stroke="currentColor" strokeWidth="12" strokeDasharray="2 3" opacity=".25" />
        <path d={`M0 7H${100 * done / (done + due)}`} stroke="currentColor" strokeWidth="12" strokeDasharray="2 3" />
      </svg>
      {label}
    </div>
  );
}

function DeckRowGlyph({ icon }: { icon: string | null }) {
  const parsed = parseDeckIcon(icon);
  if (parsed?.kind === "emoji") return <span aria-hidden="true">{parsed.emoji}</span>;
  if (parsed) return <img src={parsed.src} alt="" className="size-5 rounded object-cover" draggable={false} />;
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.45" aria-hidden="true">
      <rect x="2" y="6.5" width="16" height="11.5" rx="2.5" />
      <path d="M4.5 4h11M7 1.5h6" strokeLinecap="round" />
    </svg>
  );
}

const engravings = Array.from({ length: 4 }, (_, i) => (
  <svg className="home-engraving" viewBox="0 0 132 72" fill="none" stroke="currentColor" strokeWidth=".6" aria-hidden="true">
    {Array.from({ length: 23 }, (_, j) => {
      const f = j / 22;
      return <path key={j} d={`M-5 ${Math.round(12 + 52*f + i*2)} C32 ${Math.round(-6 + 109*f)},77 ${Math.round(78 - 80*f)},138 ${Math.round(22 + 41*f)}`} />;
    })}
  </svg>
));

export function HomeHand({ decks, title, reviews, onSelect }: {
  decks: HomeDeckRow[];
  title: string;
  reviews: boolean;
  onSelect(deck: HomeDeckRow): void;
}) {
  const { t, fmtNumber } = useI18n();
  const [hovered, setHovered] = useState<string>();
  const [focused, setFocused] = useState<string>();
  const cards = decks.slice(0, 4);
  const active = cards.find((deck) => deck.id === (hovered ?? focused));
  const count = (deck: HomeDeckRow) => t(reviews ? "editor.common.reviewCount" : "home.upcoming.cardsTotal",
    { count: deck.due, n: fmtNumber(deck.due) });
  return (
    <div className="home-hand">
      <div role="group" aria-label={title} className="home-fan" data-inspecting={!!active}>
        {cards.map((deck, i) => {
          const number = fmtNumber(deck.due);
          return (
            <button type="button" className="home-cover" key={deck.id}
              style={{ "--k": i - (cards.length - 1) / 2, "--digits": number.length } as CSSProperties}
              aria-label={`${deck.name} · ${count(deck)}`} data-lift={deck === active}
              onPointerEnter={(e) => { if (e.pointerType !== "touch") setHovered(deck.id); }}
              onPointerLeave={() => setHovered(undefined)}
              onFocus={(e) => {
                if (e.currentTarget.matches(":focus-visible")) {
                  setHovered(undefined);
                  setFocused(deck.id);
                }
              }}
              onBlur={() => setFocused(undefined)}
              onClick={() => onSelect(deck)}>
              <span className="home-face">
                <span className="home-cover-count">{number}</span>
                <span className="home-subject"><DeckRowGlyph icon={deck.icon} /></span>
                {engravings[i]}
              </span>
            </button>
          );
        })}
      </div>
      <div className="home-readout truncate" aria-live="polite">
        {active && `${active.leaf} · ${count(active)}`}
      </div>
    </div>
  );
}

export function HomeRings({ today }: { today: HomeSummary["today"] }) {
  const rings = [["new", today.dueNew], ["learn", today.dueLearning], ["review", today.dueReview]] as const;
  return (
    <svg className="home-rings" viewBox="0 0 52 52" width="48" height="48" fill="none"
      strokeWidth="4.5" strokeLinecap="round" aria-hidden="true">
      {rings.map(([kind, n], i) => (
        <g key={kind} stroke={`var(--${kind})`}>
          <circle cx="26" cy="26" r={22 - 7*i} opacity=".2" />
          {n > 0 && <circle cx="26" cy="26" r={22 - 7*i} pathLength={today.dueTotal}
            strokeDasharray={`${n} ${today.dueTotal}`} transform="rotate(-90 26 26)" />}
        </g>
      ))}
    </svg>
  );
}

export function HomeOpenList({ decks, onSelect }: { decks: HomeDeckRow[]; onSelect(deck: HomeDeckRow): void }) {
  const { fmtNumber } = useI18n();
  return (
    <ul className="home-list">
      {decks.map((deck) => (
        <li key={deck.id}>
          <button type="button" className="home-item home-deck" onClick={() => onSelect(deck)} title={deck.name}>
            <DeckRowGlyph icon={deck.icon} />
            <span className="home-title">{deck.leaf}</span>
            <span className="home-count">{fmtNumber(deck.due)}</span>
          </button>
        </li>
      ))}
    </ul>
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

function NotebookRow({ note, onOpen }: { note: HomeNote; onOpen(): void }) {
  const { t, fmtNumber } = useI18n();
  const relative = useRelativeEdited();
  const { preview, kind } = note;
  const Icon = kind === "canvas" ? PenTool : kind === "kanban" ? SquareKanban : kind === "folder" ? Folder : FileText;
  const title = note.title || t("notes.untitled.page");
  let detail = "";
  if (preview?.kind === "page") {
    detail = [preview.heading !== title && preview.heading, preview.excerpt, preview.mathPreview].filter(Boolean).join(" · ");
  } else if (preview?.kind === "canvas") {
    detail = t("home.notebook.canvasItems", { count: preview.itemCount, n: fmtNumber(preview.itemCount) });
  } else if (preview?.kind === "pdf") {
    const current = fmtNumber(preview.currentPage);
    detail = "PDF · " + (preview.totalPages
      ? t("home.notebook.pdfPageOf", { current, total: fmtNumber(preview.totalPages) })
      : t("home.notebook.pdfPage", { current }));
  }
  return (
    <button type="button" className="home-item home-note" onClick={onOpen} title={[title, detail].filter(Boolean).join(" · ")}>
      <Icon size={18} aria-hidden="true" />
      <span className="min-w-0">
        <span className="home-title">{title}</span>
        <span className="home-meta">{detail || relative(note.updated)}</span>
      </span>
      {note.pinned && <Pin size={14} aria-label={t("notes.start.pinned")} role="img" />}
    </button>
  );
}

export function HomeNotebook({ notes, hidden, onExpand, onOpen }: {
  notes: HomeNote[];
  hidden: number;
  onExpand(): void;
  onOpen(id: string): void;
}) {
  const { t, fmtNumber } = useI18n();
  return (
    <>
      <ul className="home-list">
        {notes.map((note) => (
          <li key={note.id}><NotebookRow note={note} onOpen={() => onOpen(note.id)} /></li>
        ))}
      </ul>
      {hidden > 0 && (
        <button type="button" className="home-link" onClick={onExpand}>
          {t("decks.detail.showMore", { n: fmtNumber(hidden) })}
        </button>
      )}
    </>
  );
}

export function HomeAsk({ chat, onAsk }: {
  chat?: Extract<HomeRecentItem, { kind: "chat" }>;
  onAsk(text: string, conversation?: string): void;
}) {
  const { t, fmtNumber } = useI18n();
  const edited = useRelativeEdited();
  return (
    <>
      {chat && (
        <button type="button" className="home-item home-chat" onClick={() => onAsk("", chat.id)} title={t("home.ask.lastConversation")}>
          <MessageSquare size={17} aria-hidden="true" />
          <span className="min-w-0">
            <span className="home-title">{chat.preview || chat.title}</span>
            <span className="home-meta">
              {chat.title && chat.title !== chat.preview && <span>{chat.title} · </span>}{chat.createdCardsCount
                ? t("home.ask.madeCardsToday", { count: chat.createdCardsCount, n: fmtNumber(chat.createdCardsCount) })
                : edited(chat.updatedAt)}
            </span>
          </span>
        </button>
      )}
      <div className="home-starters">
        {[t("agent.starter.notesToCards"), t("agent.starter.quizWeak"), t("agent.starter.explainVisual")].map((prompt) => (
          <button key={prompt} type="button" onClick={() => onAsk(prompt)}>
            {prompt}<ArrowUpRight size={14} aria-hidden="true" />
          </button>
        ))}
      </div>
    </>
  );
}

export function HomeTimeline({ items, onOpen }: {
  items: HomeUpcomingItem[];
  onOpen(item: HomeUpcomingItem): void;
}) {
  const { t, fmtDate, fmtNumber } = useI18n();
  return (
    <ul className="home-list">
      {items.map((item) => {
        const date = new Date(`${item.date}T12:00:00`);
        const weekday = fmtDate(date, { weekday: "short" }).replace(/\.$/, "");
        const day = item.daysUntil === 0 ? t("home.upcoming.today")
          : item.daysUntil === 1 ? t("home.upcoming.tomorrow") : "";
        const detail = item.kind === "exam"
          ? item.unseen > 0
            ? t("home.upcoming.unseenCards", { count: item.unseen, n: fmtNumber(item.unseen) })
            : t("home.upcoming.cardsTotal", { count: item.cards, n: fmtNumber(item.cards) })
          : item.kind === "event"
            ? [item.timeLabel, item.calendarName].filter(Boolean).join(" · ")
            : t("home.upcoming.boardMeta", { board: item.boardTitle });
        return (
          <li key={item.id}>
            <button type="button" className="home-item home-event" onClick={() => onOpen(item)} title={item.title}>
              <time dateTime={item.date}>
                {weekday}
                <strong>{fmtNumber(date.getDate())}</strong>
              </time>
              <span className="min-w-0">
                <span className="home-title">{item.title}</span>
                <span className="home-meta">
                  {item.kind === "exam" && item.daysUntil <= 3 && item.unseen > 0 && <i className="home-warn" />}
                  {[day, detail].filter(Boolean).join(" · ")}
                </span>
              </span>
              {item.kind === "exam" ? (
                <span className="home-practice">
                  <span>{t("home.upcoming.practice")}</span><ArrowUpRight size={15} aria-hidden="true" />
                </span>
              ) : (
                <span className="home-source">{item.kind === "event" ? t("home.upcoming.sourceEvent") : t("home.upcoming.sourceTask")}</span>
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

export function HomePathList({ rows }: { rows: HomePathRow[] }) {
  return (
    <ul className="home-list">
      {rows.map((row) => (
        <li key={row.id}>
          <button type="button" className="home-item home-path" onClick={row.onClick}>
            {row.icon}
            <span>
              <span className="home-title">{row.title}</span>
              <span className="home-meta">{row.description}</span>
            </span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

// Samples from the tour, drawn as a single stack so they share one clear destination.
export function HomeShowcase() {
  return (
    <svg className="home-showcase" viewBox="0 0 310 172" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
      <g transform="rotate(-14 80 86)">
        <rect x="26" y="24" width="106" height="126" rx="10" fill="var(--background)" />
        <g transform="translate(79 85)">
          {[0, 60, 120].map((angle) => <ellipse key={angle} rx="36" ry="13" transform={`rotate(${angle})`} />)}
          <circle r="4" fill="currentColor" />
        </g>
      </g>
      <g transform="rotate(14 230 86)">
        <rect x="178" y="24" width="106" height="126" rx="10" fill="var(--background)" />
        <rect x="196" y="63" width="70" height="48" rx="3" />
        <path d="M210 63v48m14-48v48m14-48v48m14-48v48" />
        <path d="M206 63h8v28h-8zM220 63h8v28h-8zM248 63h8v28h-8z" fill="currentColor" />
      </g>
      <g stroke="var(--foreground)">
        <rect x="99" y="10" width="112" height="132" rx="10" fill="var(--card)" />
        <path d="m155 41 31 17.5v35L155 111l-31-17.5v-35z" />
        <path d="m124 58.5 31 18 31-18m-31 18V111" />
        <path d="M155 41v35.5l31 17m-31-17-31 17" strokeDasharray="3 4" opacity=".55" />
        <circle cx="155" cy="76.5" r="4" fill="var(--foreground)" />
      </g>
    </svg>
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
  compact = false,
}: {
  decks: HomeSummary["discovery"]["freeMarketDecks"];
  installingSlug: string | null;
  onSelect(deck: HomeSummary["discovery"]["freeMarketDecks"][number]): void;
  columns?: 3 | 4;
  compact?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className={compact ? "home-market" : cn("home-shelf", columns === 3 && "home-shelf-3")}>
      {decks.map((deck) => {
        const meta = MARKET_ART_META[deck.artKey];
        const title = t(meta.titleKey);
        const Icon = { countries: Globe2, periodic: FlaskConical, morse: AudioLines, flippy: Binary }[deck.artKey];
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
            className={compact ? "home-item home-offer" : "home-cover-item"}
            disabled={isInstalling}
            onClick={() => onSelect(deck)}
            aria-label={`${title}: ${statusLabel}`}
          >
            {compact ? (
              <>
                <Icon size={19} aria-hidden="true" />
                <span className="min-w-0">
                  <span className="home-title">{title}</span>
                  <span className="home-meta">{t(meta.hookKey)}</span>
                </span>
                <span className="home-install">
                  {!deck.installed && !isInstalling && <Download size={14} aria-hidden="true" />}
                  {statusLabel}
                </span>
              </>
            ) : (
              <>
                <span className="home-cover" style={{ "--tint": meta.tint } as React.CSSProperties}>
                  {src && <img src={src} alt="" draggable={false} />}
                </span>
                <span className="home-cover-t">{title}</span>
                <span className="home-cover-s">
                  {t("home.market.free")} · <b>{statusLabel}</b>
                </span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function HomeLoadingSkeleton() {
  return (
    <div className="home-root" aria-busy="true">
      <div className="home-col">
        <div className="h-9 w-36 rounded-md bg-muted" />
        <div className="home-hero">
          <div className="h-20 w-60 max-w-full rounded-lg bg-muted" />
          <div className="h-11 w-48 max-w-full rounded-lg bg-muted" />
        </div>
        <div className="home-grid">
          {[0, 1].map((column) => (
            <div key={column} className="space-y-5">
              <div className="h-5 w-24 rounded bg-muted" />
              <div className="h-10 rounded bg-muted" />
              <div className="h-10 rounded bg-muted" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function HomeErrorBlock({ onRetry, onOpenLibrary, onOpenNotebook }: {
  onRetry(): void;
  onOpenLibrary(): void;
  onOpenNotebook(): void;
}) {
  const { t } = useI18n();
  return (
    <div className="home-root">
      <div className="home-col" role="alert">
        <AlertCircle className="mb-4 text-destructive" aria-hidden="true" />
        <h1>{t("home.error.title")}</h1>
        <p className="home-copy">{t("home.error.body")}</p>
        <div className="home-actions">
          <button type="button" className="home-cta" onClick={onRetry}>{t("home.error.tryAgain")}</button>
          <button type="button" className="home-tool" onClick={onOpenLibrary}>{t("home.error.openLibrary")}</button>
          <button type="button" className="home-tool" onClick={onOpenNotebook}>{t("home.error.openNotebook")}</button>
        </div>
      </div>
    </div>
  );
}
