import { useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowUpRight, AudioLines, Binary, ChevronRight, FileText, FlaskConical,
  Database, Folder, Globe2, MessageSquare, PenTool, Pin, SquareKanban,
} from "lucide-react";
import marketCountriesCover from "@/assets/market-covers/countries-of-the-world.webp";
import marketFlippyCover from "@/assets/market-covers/flippy-bit.webp";
import marketMorseCover from "@/assets/market-covers/morse-code-letters.webp";
import marketPeriodicCover from "@/assets/market-covers/periodic-table.webp";
import { artUrl, parseDeckIcon } from "@/lib/deck-icons";
import { useI18n } from "@/lib/i18n";
import { WinterSkinFx } from "./winter-skin-fx";
import { getAnimatedSkinFx, skinUrl } from "@/lib/deck-skins";
import { readLayout } from "@/lib/desktop-home-layout";
import { useEtudeSrc } from "@/lib/local-url";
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

/** Desktop tallies in study order. Zero stays visible so the row never changes shape. */
export function HomeTally({ news, learning, review }: { news: number; learning: number; review: number }) {
  const { t, fmtNumber } = useI18n();
  return (
    <div className="dh-tally">
      {([["new", news], ["learn", learning], ["review", review]] as const).map(([kind, count], i) => (
        <span key={kind}><HomeMark kind={kind} />{fmtNumber(count)} {t(`editor.stateLower.${i}`)}</span>
      ))}
    </div>
  );
}

/** Desktop hairline meter: reviews done today out of everything due today. */
export function HomeMeter({ done, due, label }: { done: number; due: number; label: string }) {
  const total = done + due;
  return (
    <div className="dh-meter" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuenow={done} aria-valuemax={total}>
      <i style={{ width: `${total > 0 ? Math.min(100, (100 * done) / total) : 0}%` }} />
    </div>
  );
}

export function HomeProgress({ done, due }: { done: number; due: number }) {
  const { t, fmtNumber } = useI18n();
  const total = done + due;
  const fill = total > 0 ? Math.min(100, (100 * done) / total) : 0;
  const label = t("home.hero.reviewedToday", { count: done, n: fmtNumber(done) });
  return (
    <div className="home-progress" role="progressbar" aria-label={label} aria-valuenow={done} aria-valuemax={total}>
      <svg width="100" height="14" viewBox="0 0 100 14" aria-hidden="true">
        <path d="M0 7H100" stroke="currentColor" strokeWidth="12" strokeDasharray="2 3" opacity=".25" />
        {fill > 0 && <path d={`M0 7H${fill}`} stroke="currentColor" strokeWidth="12" strokeDasharray="2 3" />}
      </svg>
      {label}
    </div>
  );
}

type DeckMotif = "physics" | "code" | "kanji" | "language" | "math" | "music" | "anatomy" | "chess";

const MOTIF_HUE: Record<DeckMotif, number> = {
  physics: 234, code: 292, kanji: 56, language: 164, math: 190, music: 345, anatomy: 25, chess: 86,
};

const SLOT_MOTIFS: DeckMotif[] = ["kanji", "physics", "code", "language", "math", "music", "anatomy", "chess"];

function detectDeckMotif(name: string, slot: number, used?: Set<DeckMotif>): DeckMotif {
  const s = name.toLowerCase();
  let preferred: DeckMotif;
  if (/phys|opti|chem|mech|wave|thermo|astro|bio|sci|fís|quím/.test(s)) preferred = "physics";
  else if (/algo|code|comp|net|prog|rust|python|js|ts|sql|graph|cs|data|sys/.test(s)) preferred = "code";
  else if (/jap|kanji|chin|hanzi|kor|hangul/.test(s)) preferred = "kanji";
  else if (/span|germ|deutsch|fren|lang|vocab|engl|port|ital|latin|idiom/.test(s)) preferred = "language";
  else if (/math|calc|alg|geom|stat|prob|lin|matr|cálc/.test(s)) preferred = "math";
  else if (/anat|med|heart|skull|neur|clin|saúde/.test(s)) preferred = "anatomy";
  else if (/mus|piano|chord|staff|ear|harm|mús/.test(s)) preferred = "music";
  else if (/chess|xadrez|tact|open|endgame/.test(s)) preferred = "chess";
  else preferred = SLOT_MOTIFS[slot % SLOT_MOTIFS.length];

  if (!used) return preferred;
  if (!used.has(preferred)) {
    used.add(preferred);
    return preferred;
  }
  const fallback = SLOT_MOTIFS.find((m) => !used.has(m)) ?? preferred;
  used.add(fallback);
  return fallback;
}

function SubjectGlyph({ motif }: { motif: DeckMotif }) {
  switch (motif) {
    case "physics":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(30 12 12)" />
          <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-30 12 12)" />
          <circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none" />
        </svg>
      );
    case "code":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="6" cy="12" r="2.2" />
          <circle cx="17.5" cy="6.5" r="2.2" />
          <circle cx="17.5" cy="17.5" r="2.2" />
          <path d="M8.1 11l7.3-3.5M8.1 13l7.3 3.5" />
        </svg>
      );
    case "kanji":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4.5 6.5h15M12 3.5v3M8 6.5c.8 4.4 3.6 8.3 8.5 11M16 6.5c-1.2 4.7-4.4 8.6-9.5 11" />
        </svg>
      );
    case "language":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" />
          <ellipse cx="12" cy="12" rx="4" ry="8.5" />
          <path d="M4 9.2h16M4 14.8h16" />
        </svg>
      );
    case "math":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M17.5 5.5h-10l5.5 6.5-5.5 6.5h10" />
        </svg>
      );
    case "music":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 18V6.5l10-2V16" />
          <circle cx="6.5" cy="18" r="2.5" />
          <circle cx="16.5" cy="16" r="2.5" />
        </svg>
      );
    case "anatomy":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 20s-7-4.4-7-10.2A4.3 4.3 0 0 1 12 6.8a4.3 4.3 0 0 1 7 3c0 5.8-7 10.2-7 10.2Z" />
          <path d="M8.5 12h2l1.2-2.2 1.5 4.2 1.1-2h1.7" />
        </svg>
      );
    case "chess":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6.5 19.5h11M8 16.5h8l-1-6.5 2-2.5-3.5-3L10 6l-1.5 2.5 2.5 1-3 7Z" />
        </svg>
      );
  }
}

function DeckRowGlyph({ icon, name = "", slot = 0, motif }: { icon: string | null; name?: string; slot?: number; motif?: DeckMotif }) {
  const parsed = parseDeckIcon(icon);
  if (parsed?.kind === "emoji") return <span aria-hidden="true">{parsed.emoji}</span>;
  if (parsed) return <img src={parsed.src} alt="" className="size-5 rounded object-cover" draggable={false} />;
  return <SubjectGlyph motif={motif ?? detectDeckMotif(name, slot)} />;
}

// Static plates share a 128 × 172 print area, with the origin at the seal.
const repeat = (n: number, draw: (i: number) => ReactNode) => Array.from({ length: n }, (_, i) => draw(i));
const plates: Record<DeckMotif, ReactNode> = {
  kanji: repeat(12, i => (
    <path key={i} transform={`translate(${i % 2 * 18 - 90} ${i * 16 - 78})`}
      d={"M0 0" + "a18 18 0 0 1 36 0".repeat(5) + "M0 0" + "m4 0a14 14 0 0 1 28 0m4 0".repeat(5)
        + "M0 0" + "m8 0a10 10 0 0 1 20 0m8 0".repeat(5)} />
  )),
  language: <>
    {repeat(6, i => <ellipse key={i} rx={16 + i * 14} ry="78" />)}
    {repeat(5, i => <ellipse key={i} rx="86" ry={12 + i * 14} />)}
    <path d="M-64 0H64M0-86V86M-64-64 64 64M-64 64 64-64" strokeDasharray="2 3" />
  </>,
  physics: repeat(6, i => (
    <g key={i} transform={`rotate(${30 * i})`}>
      <ellipse rx="34" ry="93" />
      <ellipse rx="39" ry="93" strokeDasharray="1 3" />
      <circle cx="24" cy="-66" r="2.6" fill="currentColor" />
    </g>
  )),
  code: [1, -1].map(x => (
    <g key={x} transform={`scale(${x} 1)`}>
      <path d="M8-86v27l40 40v38L8 59v27M18-86v28l38 38v40L18 58v28M0-66l39 39v54L0 66" />
      <path d="M64-54H46L26-74V-86M64 54H46L26 74V86M64-32 32 0l32 32" />
      {[-54, -19, 19, 54].map(y => <circle key={y} cx={Math.abs(y) === 54 ? 46 : 48} cy={y} r="2.4" fill="currentColor" />)}
    </g>
  )),
  math: repeat(13, i => (
    <rect key={i} x="-64" y="-64" width="128" height="128" transform={`rotate(${i * 7.5}) scale(${1.15 - i * .065})`} />
  )),
  music: repeat(18, i => <ellipse key={i} rx="44" ry="89" transform={`rotate(${10 * i})`} />),
  anatomy: repeat(5, i => (
    <g key={i} transform={`translate(${32 * i - 64} -96)`}>
      <path d={"M13 0" + "c0 32-26 32-26 64s26 32 26 64".repeat(2) + "M-13 0" + "c0 32 26 32 26 64s-26 32-26 64".repeat(2)} />
      {repeat(4, j => <path key={j} transform={`translate(0 ${64 * j})`} d="M-12 0H12M-11 8H11M-9 16H9M-5 24H5M-5 40H5M-9 48H9M-11 56H11" />)}
    </g>
  )),
  chess: repeat(7, i => (
    <path key={i} transform={`translate(-80 ${i * 32 - 96})`} fill="currentColor" fillOpacity=".36"
      d={"M0 0" + "l16-16 16 16-16 16-16-16m32 0".repeat(5)} />
  )),
};

const frame = (
  <g strokeWidth=".9">
    <rect x="-59" y="-81" width="118" height="162" rx="10" fill="none" opacity=".8" />
    <path d="M-45-77H45Q45-67 55-67V67Q45 67 45 77H-45Q-45 67-55 67V-67Q-45-67-45-77Z" opacity=".65" />
    {[0, 180].map(angle => (
      <g key={angle} transform={`rotate(${angle})`}>
        <path d="M-4-33 0-68 4-33M0-66V-35M-23-77H-9L0-71 9-77H23" />
        <path fill="currentColor" d="M0-80 3-77 0-74-3-77ZM51-77l3 3-3 3-3-3ZM55-5l3 5-3 5-3-5Z" />
        <path d="M-5-27 0-42 5-27M-5-31H5" transform="rotate(90)" />
      </g>
    ))}
    <circle r="32" fill="var(--stock)" />
    <circle r="29" strokeWidth="3" pathLength="60" strokeDasharray=".27 .73" opacity=".8" />
    <circle r="25" strokeWidth="1.25" />
    {repeat(8, i => <path key={i} transform={`rotate(${45 * i})`} d="M-3-32 0-37 3-32 0-27Z" fill="currentColor" />)}
    <path d="M-55-67Q-55-77-45-77H-23V-32L-39-23-55-32Z" fill="var(--stock)" />
    <path d="M-52-34-39-27-26-34M-47-53H-31" opacity=".6" />
  </g>
);

function HomeFace({ skin, number, children }: { skin?: string | null; number: string; children: ReactNode }) {
  const src = useEtudeSrc(skinUrl(skin));
  const [failed, setFailed] = useState<string>();
  const custom = src && src !== failed;
  const fx = custom ? getAnimatedSkinFx(skin) : undefined;
  return (
    <span className={cn("home-face", custom && "home-skin")} data-animated-skin={fx?.kind} aria-hidden="true">
      {custom ? <img src={src} alt="" draggable={false} onError={() => setFailed(src)} /> : children}
      {fx && <WinterSkinFx skin={skin} mode="fan" />}
      <span className="home-cover-count">{number}</span>
    </span>
  );
}

export function HomeHand({ decks, deckCount = decks.length, title, tomorrow = false, reviews, touchSelect = false, onSelect }: {
  decks: HomeDeckRow[];
  deckCount?: number;
  tomorrow?: boolean;
  title: string;
  reviews: boolean;
  touchSelect?: boolean;
  onSelect(deck: HomeDeckRow): void;
}) {
  const { t, fmtNumber } = useI18n();
  const [hovered, setHovered] = useState<string>();
  const [focused, setFocused] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const cards = decks.slice(0, 4);
  const extra = deckCount - cards.length;
  const tomorrowCaption = tomorrow
    ? [title, cards.map((deck) => deck.name).join(" · "),
      extra > 0 && `+${t("editor.common.deckCount", { count: extra, n: fmtNumber(extra) })}`].filter(Boolean).join(" · ")
    : "";
  const active = cards.find((deck) => deck.id === (touchSelect ? selected : hovered ?? focused));
  const count = (deck: HomeDeckRow) => t(reviews ? "editor.common.reviewCount" : "home.upcoming.cardsTotal",
    { count: deck.due, n: fmtNumber(deck.due) });
  const usedMotifs = new Set<DeckMotif>();
  const cardMotifs = cards.map((deck, i) => detectDeckMotif(deck.name, i, usedMotifs));
  return (
    <div className="home-hand">
      <div role="group" aria-label={title} className="home-fan" data-inspecting={!!active}>
        {cards.map((deck, i) => {
          const number = fmtNumber(deck.due);
          const motif = cardMotifs[i];
          const emblem = <DeckRowGlyph icon={deck.icon} name={deck.name} slot={i} motif={motif} />;
          return (
            <button type="button" className="home-cover" key={deck.id}
              data-motif={motif}
              style={{ "--k": i - (cards.length - 1) / 2, "--digits": number.length, "--fan-hue": MOTIF_HUE[motif] } as CSSProperties}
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
              aria-pressed={touchSelect ? deck === active : undefined}
              onClick={() => {
                if (touchSelect && deck !== active) setSelected(deck.id);
                else onSelect(deck);
              }}>
              <HomeFace skin={deck.skin} number={number}>
                <svg className="home-engraving" viewBox="-64 -86 128 172" preserveAspectRatio="none"
                  fill="none" stroke="currentColor" strokeWidth=".85" strokeLinejoin="round">
                  <g className="home-plate">{plates[motif]}</g>
                  {frame}
                </svg>
                <span className="home-subject">{emblem}</span>
                <span className="home-seal">{emblem}</span>
              </HomeFace>
            </button>
          );
        })}
      </div>
      <div className="home-readout" aria-live="polite" aria-atomic="true">
        {active && touchSelect ? (
          <button type="button" className="home-phone-card-link" onClick={() => onSelect(active)}>
            <span className="truncate">{active.leaf} · {count(active)}</span><ChevronRight size={14} />
          </button>
        ) : active ? (
          <span key={active.id} className="home-caption">
            <span className="truncate">{active.name}</span> · {count(active)}
          </span>
        ) : tomorrowCaption ? (
          <span key="tomorrow" className="home-caption">
            <span className="truncate" title={tomorrowCaption}>{tomorrowCaption}</span>
          </span>
        ) : null}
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
          {today.dueTotal > 0 && n > 0 && <circle cx="26" cy="26" r={22 - 7*i} pathLength={today.dueTotal}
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
      {decks.map((deck, i) => (
        <li key={deck.id}>
          <button type="button" className="home-item home-deck" onClick={() => onSelect(deck)} title={deck.name}>
            <DeckRowGlyph icon={deck.icon} name={deck.name} slot={i} />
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
  const Icon = kind === "canvas" ? PenTool : kind === "database" ? Database : kind === "kanban" ? SquareKanban : kind === "folder" ? Folder : FileText;
  const title = note.title || t("notes.untitled.page");
  let detail = "";
  if (preview?.kind === "page" || preview?.kind === "database") {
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

const MARKET_ART_META: Record<"countries" | "periodic" | "morse" | "flippy", { art: string; cover: string; tint: string; titleKey: string; hookKey: string }> = {
  countries: { art: "flags", cover: marketCountriesCover, tint: "#3f74d8", titleKey: "home.market.deck.countries.title", hookKey: "home.market.deck.countries.hook" },
  periodic: { art: "elements", cover: marketPeriodicCover, tint: "#8b5cf6", titleKey: "home.market.deck.periodic.title", hookKey: "home.market.deck.periodic.hook" },
  morse: { art: "morse", cover: marketMorseCover, tint: "#d98a3a", titleKey: "home.market.deck.morse.title", hookKey: "home.market.deck.morse.hook" },
  flippy: { art: "code", cover: marketFlippyCover, tint: "#c0569a", titleKey: "home.market.deck.flippy.title", hookKey: "home.market.deck.flippy.hook" },
};

/** Borderless cover shelf for the 4 verified 100% free Market decks (static bundled art, zero iframes). */
export function HomeCoverShelf({
  decks,
  onSelect,
  columns = 4,
  compact = false,
}: {
  decks: HomeSummary["discovery"]["freeMarketDecks"];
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
        const src = deck.coverUrl || meta.cover || artUrl(meta.art);
        const isRealCover = Boolean(deck.coverUrl || meta.cover);
        const statusLabel = t(deck.installed && deck.deckName ? "home.market.open" : "home.entry.inspect");
        return (
          <button
            key={deck.slug}
            type="button"
            className={compact ? "home-item home-offer" : "home-cover-item"}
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
                  {statusLabel}
                </span>
              </>
            ) : (
              <>
                <span
                  className="home-cover"
                  data-real-cover={isRealCover ? "true" : undefined}
                  style={{ "--tint": meta.tint } as React.CSSProperties}
                >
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

function SkeletonRow({ art = false }: { art?: boolean }) {
  return (
    <div className="dh-sk-row">
      {art && <i className="et-shimmer dh-sk-thumb" />}
      <span><i className="et-shimmer" /><i className="et-shimmer" /></span>
    </div>
  );
}

/** Loading plates in the shape of the saved Flashcards view, so content lands where its plate was. */
function DesktopHomeSkeleton() {
  const [view] = useState(() => readLayout().views.deck);
  return (
    <div className="home-root" aria-busy="true">
      <div className="dh-column dh-loading" aria-hidden="true">
        <div className="dh-lines"><i className="et-shimmer" /><i className="et-shimmer" /><i className="et-shimmer" /></div>
        <div className="dh-grid" data-editing="false">
          <div className="dh-section" data-span="2">
            <i className="et-shimmer dh-sk-title" />
            {view === "covers" ? <>
              <div className="dh-covers">{[0, 1, 2, 3].map(i => (
                <div className="et-sk-plate dh-sk-cover" key={i}>
                  <i className="et-shimmer" /><i className="et-shimmer" /><i className="et-shimmer" />
                </div>
              ))}</div>
              <i className="et-shimmer dh-sk-pill" />
            </> : view === "list" ? <>
              <div className="dh-deck-list">{[0, 1, 2, 3].map(i => <div className="et-sk-plate dh-sk-card" key={i}><SkeletonRow art /></div>)}</div>
              <i className="et-shimmer dh-sk-pill" />
            </> : (
              <div className="dh-summary">
                <div className="et-sk-plate dh-sk-hero">
                  <div><i className="et-shimmer dh-sk-count" /><i className="et-shimmer dh-sk-pill" /></div>
                  <i className="et-shimmer" /><i className="et-shimmer" />
                </div>
                <div className="et-sk-plate dh-sk-card">{[0, 1, 2].map(i => <SkeletonRow art key={i} />)}</div>
              </div>
            )}
          </div>
          {[0, 1].map(i => (
            <div className="dh-section" data-span="1" key={i}>
              <i className="et-shimmer dh-sk-title" />
              <div className="et-sk-plate dh-sk-card">{[0, 1, 2].map(j => <SkeletonRow key={j} />)}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function HomeLoadingSkeleton({ phone = false }: { phone?: boolean }) {
  if (!phone) return <DesktopHomeSkeleton />;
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

export function HomeErrorBlock({ phone, onRetry, onOpenLibrary, onOpenNotebook }: {
  phone?: boolean;
  onRetry(): void;
  onOpenLibrary(): void;
  onOpenNotebook(): void;
}) {
  const { t } = useI18n();
  return (
    <div className="home-root">
      <div className={phone ? "home-col" : "dh-column dh-error"} role="alert">
        <div className="dh-error-emblem" aria-hidden="true">
          <svg viewBox="0 0 40 40" width="40" height="40" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12.5 29.5h15.2a6.3 6.3 0 0 0 1.3-12.46A9.2 9.2 0 0 0 17.4 10.6" />
            <path d="M11.7 13.7a9.1 9.1 0 0 0-.6 3.55A6.15 6.15 0 0 0 12.5 29.5" />
            <path d="m7.5 7.5 25 25" />
          </svg>
        </div>
        <h1>{t("home.error.title")}</h1>
        <p className="home-copy">{t("home.error.body")}</p>
        <div className="dh-error-actions">
          <button type="button" className="home-cta" onClick={onRetry}>{t("home.error.tryAgain")}</button>
          <div className="dh-error-links">
            <button type="button" className="dh-link" onClick={onOpenLibrary}>{t("home.error.openLibrary")}</button>
            <button type="button" className="dh-link" onClick={onOpenNotebook}>{t("home.error.openNotebook")}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
