// Medium-authentic v2 primitives for Etude Home (open canvas first, max 1 filled surface per screen).
// Pure editorial typography, static bundled artwork, and crisp hairline rules.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ArrowUp,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Mic,
  Plus,
  Sparkles,
} from "lucide-react";
import countriesMarketCover from "@/assets/market-covers/countries-of-the-world.webp";
import periodicMarketCover from "@/assets/market-covers/periodic-table.webp";
import morseMarketCover from "@/assets/market-covers/morse-code-letters.webp";
import flippyMarketCover from "@/assets/market-covers/flippy-bit.webp";
import { api, type CalendarOccurrence, type NoteDoc, type NotePreview, type NoteSummary } from "@/lib/api";
import { BANNER_PRESETS } from "@/lib/banner";
import { artUrl } from "@/lib/deck-icons";
import { defaultEditorialSkin, editorialSkinUrl, skinUrl } from "@/lib/deck-skins";
import { haptic } from "@/lib/haptics";
import { homeCalendarDays, type HomeMonth } from "@/lib/home-calendar";
import { homeShelfNotes } from "@/lib/home-notes";
import { useI18n } from "@/lib/i18n";
import { useEtudeSrc } from "@/lib/local-url";
import { EXIT_MS, prefersReducedMotion, usePresence } from "@/lib/motion-presence";
import { playSound, primeSounds } from "@/lib/sounds";
import { Logo } from "@/components/logo";
import { DeckEtudimOverlay } from "@/components/deck-etudim-overlay";
import { PatternSvg } from "@/components/profile-header";
import {
  PhoneAgendaIcon,
  PhoneCardGlyph,
  PhoneImportIcon,
  PhonePenIcon,
  PhonePinIcon,
} from "@/components/phone-icons";
import { PhoneAskButton, PhoneMenuButton, useSheetDetent } from "@/components/phone-shell";
import {
  addDaysKey,
  computeDialSegments,
  dayKey,
  dialPolar,
  dialSectorPath,
  dynamicMonthWeeks,
  formatClock24,
  formatDurationCompact,
  fromDayKey,
  startOfWeek,
  type PhoneTimedEntry,
} from "@/pages/calendar/calendar-utils";
import type { HomeDeckRow, HomeRecentItem, HomeSummary } from "@/lib/home";
import { cn } from "@/lib/utils";

export type PhoneHomeModuleId = "flashcards" | "agenda" | "notebook" | "etudex" | "capture";
export type PhoneHomeModuleSize = "full" | "compact";

export type PhoneHomeFlashcardsView = "carousel" | "list" | "compact";
export type PhoneHomeAgendaView = "week" | "ring" | "month" | "activities";
export type PhoneHomeNotebookView = "cards" | "list" | "expanded";
export type PhoneHomeEtudexView = "bar" | "starters" | "minimal";
export type PhoneHomeCaptureView = "grid" | "pills";

export type PhoneHomeModuleView =
  | PhoneHomeFlashcardsView
  | PhoneHomeAgendaView
  | PhoneHomeNotebookView
  | PhoneHomeEtudexView
  | PhoneHomeCaptureView;

export interface PhoneHomeViewOption<V extends string = string> {
  id: V;
  /** i18n keys for the view name and its one-line hint. */
  label: string;
  hint: string;
}

export const PHONE_HOME_VIEW_OPTIONS: {
  flashcards: readonly PhoneHomeViewOption<PhoneHomeFlashcardsView>[];
  agenda: readonly PhoneHomeViewOption<PhoneHomeAgendaView>[];
  notebook: readonly PhoneHomeViewOption<PhoneHomeNotebookView>[];
  etudex: readonly PhoneHomeViewOption<PhoneHomeEtudexView>[];
  capture: readonly PhoneHomeViewOption<PhoneHomeCaptureView>[];
} = {
  flashcards: [
    { id: "carousel", label: "home.phone.view.carousel", hint: "home.phone.viewHint.carousel" },
    { id: "list", label: "home.phone.view.list", hint: "home.phone.viewHint.deckList" },
    { id: "compact", label: "home.phone.view.summary", hint: "home.phone.viewHint.summary" },
  ],
  agenda: [
    { id: "week", label: "home.phone.view.week", hint: "home.phone.viewHint.week" },
    { id: "ring", label: "home.phone.view.ring", hint: "home.phone.viewHint.ring" },
    { id: "month", label: "home.phone.view.month", hint: "home.phone.viewHint.month" },
    { id: "activities", label: "home.phone.view.activities", hint: "home.phone.viewHint.activities" },
  ],
  notebook: [
    { id: "cards", label: "home.phone.view.cards", hint: "home.phone.viewHint.cards" },
    { id: "list", label: "home.phone.view.list", hint: "home.phone.viewHint.noteList" },
    { id: "expanded", label: "home.phone.view.expanded", hint: "home.phone.viewHint.expanded" },
  ],
  etudex: [
    { id: "bar", label: "home.phone.view.askBar", hint: "home.phone.viewHint.askBar" },
    { id: "starters", label: "home.phone.view.starters", hint: "home.phone.viewHint.starters" },
    { id: "minimal", label: "home.phone.view.minimal", hint: "home.phone.viewHint.minimal" },
  ],
  capture: [
    { id: "grid", label: "home.phone.view.strip", hint: "home.phone.viewHint.strip" },
    { id: "pills", label: "home.phone.view.list", hint: "home.phone.viewHint.captureList" },
  ],
};

export interface PhoneHomeModule {
  id: PhoneHomeModuleId;
  enabled: boolean;
  size: PhoneHomeModuleSize;
  view: PhoneHomeModuleView;
}

const PHONE_HOME_LAYOUT_KEY = "etude.phone.homeModules.v2";
const PHONE_CAL_DONE_KEY = "etude.calendar.phoneDone";

export const DEFAULT_PHONE_HOME_MODULES: PhoneHomeModule[] = [
  { id: "flashcards", enabled: true, size: "full", view: "carousel" },
  { id: "agenda", enabled: true, size: "full", view: "week" },
  { id: "notebook", enabled: true, size: "compact", view: "cards" },
  { id: "etudex", enabled: false, size: "compact", view: "bar" },
  { id: "capture", enabled: false, size: "compact", view: "grid" },
];

export function defaultViewForModule(id: PhoneHomeModuleId, size?: PhoneHomeModuleSize): PhoneHomeModuleView {
  if (id === "flashcards") return size === "compact" ? "compact" : "carousel";
  if (id === "agenda") return size === "compact" ? "activities" : "week";
  if (id === "notebook") return size === "full" ? "expanded" : "cards";
  if (id === "etudex") return size === "full" ? "starters" : "bar";
  return "grid";
}

export function sizeForModuleView(id: PhoneHomeModuleId, view: PhoneHomeModuleView): PhoneHomeModuleSize {
  if (id === "flashcards") return view === "carousel" ? "full" : "compact";
  if (id === "agenda") return view === "activities" ? "compact" : "full";
  if (id === "notebook") return view === "expanded" ? "full" : "compact";
  if (id === "etudex") return view === "starters" ? "full" : "compact";
  return "compact";
}

function normalizeViewForModule(
  id: PhoneHomeModuleId,
  rawView: unknown,
  size: PhoneHomeModuleSize,
): PhoneHomeModuleView {
  const allowed = PHONE_HOME_VIEW_OPTIONS[id] as readonly PhoneHomeViewOption[];
  if (typeof rawView === "string" && allowed.some((o) => o.id === rawView)) {
    return rawView as PhoneHomeModuleView;
  }
  return defaultViewForModule(id, size);
}

export function readPhoneHomeModules(): PhoneHomeModule[] {
  try {
    const raw = localStorage.getItem(PHONE_HOME_LAYOUT_KEY);
    if (!raw) return DEFAULT_PHONE_HOME_MODULES.map((m) => ({ ...m }));
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_PHONE_HOME_MODULES.map((m) => ({ ...m }));
    const validIds = new Set<PhoneHomeModuleId>(DEFAULT_PHONE_HOME_MODULES.map((m) => m.id));
    const seen = new Set<PhoneHomeModuleId>();
    const result: PhoneHomeModule[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as { id?: unknown; enabled?: unknown; size?: unknown; view?: unknown };
      const id = rec.id as PhoneHomeModuleId;
      if (!validIds.has(id) || seen.has(id)) continue;
      seen.add(id);
      const rawSize: PhoneHomeModuleSize = rec.size === "full" ? "full" : "compact";
      const view = normalizeViewForModule(id, rec.view, rawSize);
      result.push({
        id,
        enabled: Boolean(rec.enabled),
        view,
        size: sizeForModuleView(id, view),
      });
    }
    for (const fallback of DEFAULT_PHONE_HOME_MODULES) {
      if (!seen.has(fallback.id)) result.push({ ...fallback });
    }
    return result;
  } catch {
    return DEFAULT_PHONE_HOME_MODULES.map((m) => ({ ...m }));
  }
}

export function writePhoneHomeModules(modules: PhoneHomeModule[]): void {
  try {
    localStorage.setItem(PHONE_HOME_LAYOUT_KEY, JSON.stringify(modules));
  } catch {
    // Ignore storage errors in restricted frames.
  }
}

/** Quiet inline view switcher popover placed right inside a Home section header. */
export function PhoneSectionViewPicker<V extends string>({
  sectionLabel,
  value,
  options,
  onChange,
}: {
  sectionLabel: string;
  value: V;
  options: readonly PhoneHomeViewOption<V>[];
  onChange(next: V): void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const active = options.find((o) => o.id === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="home-p-view-wrap" data-home-view-picker={sectionLabel.toLowerCase()}>
      <button
        type="button"
        className="home-p-view-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("home.phone.viewAria", { section: sectionLabel, view: t(active.label) })}
        onClick={() => {
          haptic("light");
          setOpen((v) => !v);
        }}
      >
        <span>{t(active.label)}</span>
        <ChevronDown className="size-3.5 shrink-0" strokeWidth={2.1} aria-hidden="true" />
      </button>
      {open && (
        <div role="menu" aria-label={t("home.phone.viewsAria", { section: sectionLabel })} className="home-p-view-menu">
          {options.map((opt) => {
            const isSelected = opt.id === value;
            return (
              <button
                key={opt.id}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                className={cn("home-p-view-opt", isSelected && "is-active")}
                onClick={() => {
                  haptic("selection");
                  onChange(opt.id);
                  setOpen(false);
                }}
              >
                <span className="home-p-view-opt-text">
                  <strong>{t(opt.label)}</strong>
                  <small>{t(opt.hint)}</small>
                </span>
                <Check
                  className={cn("size-4 shrink-0 transition-opacity", isSelected ? "opacity-100" : "opacity-0")}
                  strokeWidth={2.2}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Resolves collector artwork for a deck (custom skin first, deterministic editorial cover fallback). */
export function deckArtUrl(deck: Pick<HomeDeckRow, "skin" | "name">): string | undefined {
  return skinUrl(deck.skin) || editorialSkinUrl(deck.name);
}

/** Resolves collector artwork via useEtudeSrc so synced /media/files/... covers load offline on mobile/web. */
export function useDeckArtSrc(deck: Pick<HomeDeckRow, "skin" | "name"> | null | undefined): string | undefined {
  const customRaw = deck ? skinUrl(deck.skin) : undefined;
  const customSrc = useEtudeSrc(customRaw);
  const fallback = deck ? editorialSkinUrl(deck.name) : undefined;
  return customSrc || fallback;
}

export function DeckArtImage({
  deck,
  loading,
  decoding,
}: {
  deck: Pick<HomeDeckRow, "skin" | "name">;
  loading?: "lazy" | "eager";
  decoding?: "async" | "sync" | "auto";
}) {
  const customRaw = skinUrl(deck.skin);
  const customSrc = useEtudeSrc(customRaw);
  const fallback = editorialSkinUrl(deck.name);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  useEffect(() => {
    setFailedSrc(null);
  }, [customRaw]);
  const src = customSrc && failedSrc !== customSrc ? customSrc : fallback;
  if (!src) return null;
  return (
    <img
      src={src}
      alt=""
      loading={loading}
      decoding={decoding}
      draggable={false}
      onError={() => {
        if (customSrc && src === customSrc && fallback) setFailedSrc(customSrc);
      }}
    />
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

/** Inline separated FSRS state breakdown (new / learning / review); compact keeps the shapes and numbers only. */
export function HomeBreakdown({ review, learning, news, compact = false }: {
  review: number;
  learning: number;
  news: number;
  compact?: boolean;
}) {
  const { t, fmtNumber } = useI18n();
  const label = (key: string) => (compact ? <span className="sr-only">{t(key)}</span> : t(key));
  return (
    <div className="home-breakdown">
      <span className="home-bk">
        <HomeMark kind="new" />
        <b>{fmtNumber(news)}</b>
        {label("home.hero.newLabel")}
      </span>
      <span className="home-bk">
        <HomeMark kind="learn" />
        <b>{fmtNumber(learning)}</b>
        {label("home.hero.learningLabel")}
      </span>
      <span className="home-bk">
        <HomeMark kind="review" />
        <b>{fmtNumber(review)}</b>
        {label("home.phone.reviewLabel")}
      </span>
    </div>
  );
}

/** Quiet state marker for completion or recovery (frameless open-canvas glyph for errors). */
export function HomeEmblem({ kind, className }: { kind: "check" | "error"; className?: string }) {
  if (kind === "error") {
    return (
      <span className={cn("home-emblem-open", className)} aria-hidden="true">
        <svg viewBox="0 0 40 40" className="size-10" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12.5 29.5h15.2a6.3 6.3 0 0 0 1.3-12.46A9.2 9.2 0 0 0 17.4 10.6" />
          <path d="M11.7 13.7a9.1 9.1 0 0 0-.6 3.55A6.15 6.15 0 0 0 12.5 29.5" />
          <path d="m7.5 7.5 25 25" />
        </svg>
      </span>
    );
  }
  return (
    <span className={cn("home-emblem text-foreground", className)} aria-hidden="true">
      <Check className="size-5" strokeWidth={2.2} />
    </span>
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

/** Bare relative time for metadata lines, such as "2h ago". */
function useRelativeShort() {
  const { t, fmtNumber, fmtDate } = useI18n();
  return (iso: string): string => {
    const mins = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
    if (!Number.isFinite(mins) || mins < 2) return t("home.phone.justNow");
    if (mins < 60) return t("home.phone.agoMinutes", { n: fmtNumber(mins) });
    const hours = Math.floor(mins / 60);
    if (hours < 24) return t("home.phone.agoHours", { n: fmtNumber(hours) });
    const days = Math.floor(hours / 24);
    if (days === 1) return t("home.phone.yesterday");
    if (days < 7) return t("home.phone.agoDays", { n: fmtNumber(days) });
    return fmtDate(iso, { month: "short", day: "numeric" });
  };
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

export interface HomePathRow {
  id: string;
  icon: ReactNode;
  title: string;
  description?: string;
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
              {row.description && <span className="home-path-d">{row.description}</span>}
            </span>
            <ChevronRight className="home-path-ch size-4" strokeWidth={2} aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Static schematic SVG glyph for each Day-0 Showcase cell (zero iframes). */
function ShowcaseGlyph({ kind }: { kind: keyof typeof specimens }) {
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

const oru = "var(--specimen-oru)";
const ivory = "var(--specimen-ivory)";
const ebony = "var(--specimen-ebony)";

function PianoSpecimen() {
  return (
    <>
      <rect x="47" y="9" width="58" height="24" rx="12" fill="var(--card)" stroke="var(--border)" />
      <path d="M66 15v10a3.3 2.6-20 1 1-1.6-2.3V15l6-1.5v3l-4.4 1Z" fill={oru} />
      <text x="74" y="26" fontSize="14" fontWeight="600" fill="currentColor">Am⁷</text>
      <rect x="10" y="40" width="132" height="70" rx="6" fill={ebony} stroke="var(--border)" />
      {["C", "D", "E", "F", "G", "A", "B"].map((note, i) => (
        <g key={note} transform={`translate(${13 + 18 * i} 43)`}>
          <rect width="18" height="64" rx="3" fill={ivory} stroke={ebony} strokeWidth="1.2" />
          <path d="M1 59q8 2 16 0v2q0 2-2 2H3q-2 0-2-2Z" fill={ebony} opacity=".2" />
          {"CEGA".includes(note) && (
            <>
              <rect x=".6" y=".6" width="16.8" height="62.8" rx="2.6" fill="color-mix(in srgb, var(--specimen-oru) 34%, transparent)" />
              <circle cx="9" cy="51" r="3.2" fill={oru} stroke={ebony} strokeOpacity=".4" />
            </>
          )}
        </g>
      ))}
      {[1, 2, 4, 5, 6].map((i) => (
        <g key={i} transform={`translate(${8 + 18 * i} 43)`}>
          <rect y="2" width="11" height="39" rx="2.5" fill={ebony} opacity=".24" />
          <rect width="10" height="39" rx="2" fill={ebony} />
          <rect x="1.5" y="1" width="7" height="34" rx="1" fill={ivory} opacity=".14" />
          <path d="M2 35h6" stroke={ivory} strokeOpacity=".38" />
        </g>
      ))}
      <path d="M13 44h126" stroke={ebony} strokeWidth="3" opacity=".35" />
    </>
  );
}

function ChessSpecimen() {
  const move = "M55 69V57Q55 48 35 33m1 7-1-7 7-1";
  const pawn = "M5 19v-2q0-2 3.5-3.5L10 10a4 4 0 1 1 2 0l1.5 3.5Q17 15 17 17v2Z";
  return (
    <>
      <g transform="translate(32 15)">
        <rect width="88" height="88" rx="8" fill="color-mix(in srgb, var(--specimen-ivory) 82%, var(--specimen-ebony))" />
        <path
          fill="color-mix(in srgb, var(--specimen-ivory) 48%, var(--specimen-ebony))"
          d="M22 0h22v22H22ZM66 0h14a8 8 0 0 1 8 8v14H66ZM0 22h22v22H0ZM44 22h22v22H44ZM22 44h22v22H22ZM66 44h22v22H66ZM0 66h22v22H8a8 8 0 0 1-8-8ZM44 66h22v22H44Z"
        />
        <path d="M44 66h22v22H44Z" fill={oru} opacity=".42" />
        <rect x="22" y="22" width="22" height="22" fill="var(--background)" fillOpacity=".8" />
        <rect x="23" y="23" width="20" height="20" rx="3" fill={oru} fillOpacity=".2" stroke={oru} strokeWidth="1.5" />
        <g fill={ebony} stroke={ivory} strokeWidth=".65" strokeLinejoin="round">
          <path transform="translate(44)" d="M4 3h3.5v3h2V3h3v3h2V3H18v5l-2.6 2 .6 5 2 2v2H4v-2l2-2 .6-5L4 8ZM6 15h10M6.6 10h8.8" />
          <g transform="translate(66)">
            <path d="M10 1h2v2h2v1.7h-2V7h-2V4.7H8V3h2Z" />
            <path d="M11 5Q8 7 9 10C4 5 0 10 5 15l1 1-1 3h12l-1-3 1-1c5-5 1-10-4-5q1-3-2-5ZM6 16q5-2 10 0M11 7v6" />
          </g>
          <path transform="translate(44 22)" d={pawn} />
          <path transform="translate(66 22)" d={pawn} />
        </g>
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={move} stroke="var(--background)" strokeOpacity=".72" strokeWidth="5.5" />
          <path d={move} stroke={oru} strokeWidth="3.2" />
        </g>
        <g transform="translate(44 66)" fill={ivory} stroke={ebony} strokeWidth="1.35">
          <path strokeLinejoin="round" d="M5 17q0-3 4-6l1-2-5 3-2-2 4-5V2l3 1.5Q19 3 18 17ZM4 17h15v3H4Z" />
          <circle cx="8.5" cy="6.5" r=".95" fill={ebony} stroke="none" />
          <path d="M12 6q4 2 3 8" fill="none" />
        </g>
      </g>
      <rect x="32" y="15" width="88" height="88" rx="8" fill="none" stroke="var(--border)" />
    </>
  );
}

function MapSpecimen() {
  const ink = "var(--muted-foreground)";
  return (
    <>
      <g fill="none" stroke="currentColor" strokeWidth=".75" opacity=".14">
        {Array.from({ length: 6 }, (_, i) => <path key={`h${i}`} d={`M0 ${9 + i * 20}q76 ${(i - 1) * 3} 152 0`} />)}
        {Array.from({ length: 7 }, (_, i) => <path key={`v${i}`} d={`M${4 + i * 24} 0q0 84 ${(3 - i) * 4} 118`} />)}
      </g>
      <g strokeLinejoin="round">
        <path
          fill={ink} fillOpacity=".2" stroke={ink}
          d="M43 17l5-5 7-2-1 5 4-1 1-4 6 3 7 1 2 3 5 1 6 4 4 1 4 4 2 3 5-1 6 3 5 1 5 4-2 5-4 4-2 8-5 5-6 1-4 4-2 6-5 3-4 2-5-2 3 7-5 4-5 1-1 5-4 2 2 3-5 4 1 5 4 3-9-1-4-5 1-4-3-2 2-7-2-2 3-10 1-13 1-8-10-6-4-8-5-5 2-4-2-2 5-6Z"
        />
        <path
          fill="color-mix(in srgb, var(--specimen-oru) 32%, transparent)" stroke={oru} strokeWidth="1.25"
          d="M93 27l2 3 5-1 6 3 5 1 5 4-2 5-4 4-2 8-5 5-6 1-4 4-2 6-5 3-5-4 5-6-2-4-5-1-1-7-8-3-2-6-7 2-1-3-6-1 3-6 6-2 1-7-3-2 6 1 5-3-2-3 6 1 1 5 6 2 5-1 1-2Z"
        />
        <path d="M58 55l4-11m-7-4-8-7-7-1m24-7-8-2-5 6-4 4m9 67 6-36 4-6 12 1 4 10-5 4m-11-15 3-10m8 11 1-7" stroke={ink} opacity=".65" strokeWidth=".8" fill="none" />
      </g>
      <g transform="translate(94 51)" stroke={oru}>
        <circle r="13" fill="none" opacity=".42" />
        <circle r="8" fill={oru} fillOpacity=".16" />
        <path d="M0 0Q-6-7-6-11a6 6 0 1 1 12 0Q6-7 0 0Z" fill={oru} stroke="var(--background)" strokeWidth="1.2" />
        <circle cy="-11" r="2" fill="var(--background)" stroke="none" />
      </g>
    </>
  );
}

function CodeSpecimen() {
  return (
    <>
      <rect x="8" y="10" width="136" height="98" rx="10" fill="color-mix(in srgb, var(--background) 72%, var(--card))" />
      <g fontFamily="var(--font-mono)" fontSize="12" fill="currentColor">
        <text x="18" y="33"><tspan fill={oru}>fn</tspan> roman(<tspan fill="var(--new)">s</tspan>) {"{"}</text>
        <text x="32" y="51"><tspan fill={oru}>return</tspan> <tspan fill="var(--new)">14</tspan>;</text>
        <text x="18" y="69">{"}"}</text>
      </g>
      <path d="M12 78h128" stroke="var(--phone-rule, var(--et-hairline))" />
      <circle cx="27" cy="93" r="7" fill="var(--review)" />
      <path d="m23.5 93 2.5 2.5 4.5-5" stroke="var(--background)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <text x="41" y="97" fill="var(--review)" fontSize="12" fontWeight="600">4/4 passed</text>
    </>
  );
}

function DrawSpecimen() {
  return (
    <>
      <rect x="34" y="17" width="84" height="84" rx="6" fill="color-mix(in srgb, var(--background) 52%, var(--card))" stroke="currentColor" strokeOpacity=".16" />
      <path d="M76 17v84M34 59h84" stroke="var(--muted-foreground)" strokeDasharray="3 3" opacity=".45" />
      <g fill="currentColor">
        <path d="M71 27q4-2 10 3 2 2 0 6-2 15-1 45 0 9-7 12-3-7-13-12 12 3 13 0 2-26 0-48Z" />
        <path d="M43 50q4 2 18-3l4-2q7 3 6 6l-4 5Q57 76 38 82q15-10 23-30l-12 5q-4 0-6-7Z" />
        <path d="M97 35q6 2 7 8-12 9-22 12 14-13 15-20Z" />
        <path d="M78 42Q91 65 113 75q-8 5-14 4-14-12-21-37Z" />
      </g>
      <circle cx="111" cy="76" r="3.2" fill={oru} stroke="var(--card)" strokeWidth="1.2" />
    </>
  );
}

function CrystalSpecimen() {
  return (
    <>
      <g transform="rotate(-18 76 59)" fill="none" stroke={oru} strokeWidth="1.5">
        <ellipse cx="76" cy="59" rx="66" ry="23" strokeDasharray="4 4" opacity=".6" />
        <path d="M20 47q-10 5-10 12m-4-5 4 6 5-5" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <g stroke="var(--background)" strokeLinejoin="round">
        <path d="M76 13 39 36 36 77 76 105 116 77 113 36Z" fill="var(--background)" />
        <g fill="currentColor">
          <path d="M76 13 39 36 76 52Z" opacity=".84" />
          <path d="M76 13 76 52 113 36Z" opacity=".53" />
          <path d="M39 36 36 77 55 72Z" opacity=".42" />
          <path d="M39 36 55 72 76 52Z" opacity=".67" />
          <path d="M76 52 55 72 76 105Z" opacity=".32" />
          <path d="M55 72 36 77 76 105Z" opacity=".19" />
          <path d="M76 52 76 105 116 77Z" opacity=".47" />
          <path d="M76 52 116 77 113 36Z" fill={oru} opacity=".74" />
        </g>
      </g>
      <g transform="rotate(-18 76 59)" stroke={oru} fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 59a66 23 0 0 0 132 0" stroke="var(--background)" strokeWidth="3.5" opacity=".65" />
        <path d="M10 59a66 23 0 0 0 132 0" strokeWidth="1.6" strokeDasharray="4 4" />
        <path d="M130 72q12-5 12-13m-5 4 5-5 4 6" strokeWidth="1.7" />
      </g>
    </>
  );
}

const specimens = {
  piano: { key: "home.blank.tilePiano", badge: "Am⁷", Stage: PianoSpecimen },
  chess: { key: "home.blank.tileChess", badge: "Nf7#", Stage: ChessSpecimen },
  map: { key: "home.blank.tileMap", badge: "BRA", Stage: MapSpecimen },
  code: { key: "home.blank.tileCode", badge: "✓ 4/4", Stage: CodeSpecimen },
  draw: { key: "home.blank.tileDraw", badge: "水", Stage: DrawSpecimen },
  "3d": { key: "home.blank.tile3d", badge: "360°", Stage: CrystalSpecimen },
} as const;

export function HomeShowcaseRibbon({
  onLaunch,
  busy,
  mobile = false,
}: {
  onLaunch(): void;
  busy?: boolean;
  mobile?: boolean;
}) {
  const { t } = useI18n();
  if (mobile) {
    return (
      <div className="home-p-specimens" data-home-surface="ribbon" data-no-swipe="">
        {Object.values(specimens).map(({ key, badge, Stage }) => (
          <button type="button" key={key} className="home-p-specimen" data-no-liquid="" disabled={busy} onClick={onLaunch}>
            <span className="home-p-specimen-stage" aria-hidden="true">
              <svg viewBox="0 0 152 118" fill="none">
                <Stage />
              </svg>
            </span>
            <span className="home-p-specimen-meta">
              <strong>{t(key)}</strong>
              <small>{badge}</small>
            </span>
          </button>
        ))}
      </div>
    );
  }

  const tiles = ["3d", "chess", "piano", "code", "map", "draw"] as const;
  return (
    <div className="home-ribbon" data-home-surface="ribbon">
      {tiles.map((kind) => (
        <button key={kind} type="button" className="home-rb-cell" disabled={busy} onClick={onLaunch}>
          <ShowcaseGlyph kind={kind} />
          <span>{t(specimens[kind].key)}</span>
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

export function HomeTopBar({ children, folded = false, hidden }: {
  children: ReactNode;
  folded?: boolean;
  hidden?: boolean;
}) {
  return (
    <div
      hidden={hidden}
      data-folded={folded}
      data-collapse-driven="true"
      className="score-fold fixed inset-x-0 top-0 z-20 flex h-[calc(3.75rem+env(safe-area-inset-top))] items-end desktop:hidden"
    >
      <div className="relative z-10 flex h-[3.75rem] w-full items-center justify-between gap-2 px-4">
        {children}
      </div>
    </div>
  );
}

export function HomeLoadingSkeleton() {
  const { t } = useI18n();
  return (
    <div className="home-root home-phone-root min-h-dvh" role="status" aria-busy="true" aria-label={t("decks.common.loading")}>
      <HomeTopBar>
        <PhoneMenuButton className="-ml-2 opacity-60" />
        <div className="flex shrink-0 items-center gap-0 opacity-45 pointer-events-none" aria-hidden="true">
          <span className="m-glass-btn size-11 grid place-items-center">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-[19px]">
              <path d="M4 7h4m4 0h8M4 17h10m4 0h2M10 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM18 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z" />
            </svg>
          </span>
          <span className="m-glass-btn -mr-2 size-11 grid place-items-center">
            <Logo className="size-[22px] text-current" />
          </span>
        </div>
      </HomeTopBar>
      <header className="home-p-pad pt-[calc(55px+env(safe-area-inset-top))]">
        <h1 className="home-p-h1">{t("shell.nav.home")}</h1>
      </header>
      <div className="home-s1-placeholder" aria-hidden="true">
        <div className="home-s1-sk-card">
          <div className="home-s1-sk-head">
            <span className="m-shimmer h-3 w-16 rounded-[4px]" />
            <span className="m-shimmer h-[26px] w-[186px] rounded-[7px]" />
            <span className="m-shimmer h-3.5 w-[118px] rounded-[5px]" />
          </div>
          <div className="home-s1-sk-foot">
            <span className="m-shimmer h-3.5 w-14 rounded-[4px]" />
            <span className="m-shimmer h-3.5 w-12 rounded-[4px]" />
          </div>
        </div>
      </div>
      <div className="home-s1-dots opacity-45" aria-hidden="true">
        <i className="is-on" />
        <i />
        <i />
        <i />
      </div>
      <div className="m-shimmer mx-auto my-3.5 h-[14px] w-44 rounded-[5px]" aria-hidden="true" />
      <div className="home-s1-sk-cta m-shimmer" aria-hidden="true" />
      <div className="home-p-mod">
        <div className="home-p-mod-head">
          <h2 className="opacity-55">{t("shell.nav.agenda")}</h2>
        </div>
        <div className="home-p-week" aria-hidden="true">
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="home-p-sk-day">
              <span className="m-shimmer h-2.5 w-6 rounded-[3px]" />
              <span className="m-shimmer size-8 rounded-full" />
            </div>
          ))}
        </div>
        <div className="home-p-agenda-list" aria-hidden="true">
          <AgendaPlaceholderRows />
        </div>
      </div>
    </div>
  );
}

/** Three agenda rows with the same columns and heights as the loaded list. */
function AgendaPlaceholderRows() {
  return [172, 134, 118].map((width, i) => (
    <div key={width} className="home-p-agenda-placeholder" aria-hidden="true">
      <span className="home-p-sk-time">
        <span className="m-shimmer h-[11px] w-[36px] rounded-[3px]" />
      </span>
      <span className="m-shimmer size-[18px] shrink-0 rounded-full" />
      <span className="flex min-w-0 flex-1 flex-col gap-[7px]">
        <span className="m-shimmer h-[13px] rounded-[4px]" style={{ width }} />
        {i === 0 && <span className="m-shimmer h-[10px] w-[96px] rounded-[3px]" />}
      </span>
    </div>
  ));
}

/** Clean open-canvas recovery block when GET /api/home fails unexpectedly. */
export function HomeErrorBlock({
  onRetry,
  onOpenLibrary,
  onOpenNotebook,
  mobile = false,
}: {
  onRetry(): void;
  onOpenLibrary(): void;
  onOpenNotebook(): void;
  mobile?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className={cn("home-root", mobile && "home-phone-root")}>
      {mobile && (
        <HomeTopBar>
          <PhoneMenuButton className="-ml-2" />
          <PhoneAskButton />
        </HomeTopBar>
      )}
      <div className={mobile ? "home-p-recovery" : "home-scroll"}>
        <div className={mobile ? "home-p-empty" : "home-col pt-10"} role="alert">
          <HomeEmblem kind="error" className={mobile ? undefined : "mb-4"} />
          <h1 id="home-error-heading" className="home-hero-h">
            {mobile ? t("home.phone.errorTitle") : t("home.error.title")}
          </h1>
          <p className="home-hero-body">{t("home.error.body")}</p>
          <div className="home-acts">
            <button type="button" className={mobile ? "home-p-cta" : "home-cta"} onClick={onRetry}>
              {t("home.error.tryAgain")}
            </button>
            <button type="button" className="home-tact" onClick={onOpenLibrary}>
              {mobile ? t("home.phone.openLibrary") : t("home.error.openLibrary")}
            </button>
            <button type="button" className="home-tact" onClick={onOpenNotebook}>
              {mobile ? t("home.phone.openNotebook") : t("home.error.openNotebook")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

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

function flattenDocText(nodes?: NoteDoc[]): string {
  if (!nodes?.length) return "";
  const parts: string[] = [];
  for (const node of nodes) {
    if (node.type === "text" && node.text) {
      parts.push(node.text);
    } else if (node.type === "mathInline" && typeof node.attrs?.latex === "string") {
      parts.push(node.attrs.latex);
    } else if (node.content?.length) {
      const inner = flattenDocText(node.content);
      if (inner) parts.push(inner);
    }
  }
  return parts.join("").replace(/\s+/g, " ").trim();
}

function excerptFromPreview(title: string, preview: NotePreview | undefined, recent: HomeRecentItem | undefined): string {
  if (preview?.blocks?.length) {
    const lines: string[] = [];
    for (let i = 0; i < preview.blocks.length && lines.length < 3; i++) {
      const block = preview.blocks[i];
      const text = flattenDocText(block.content);
      if (!text) continue;
      if (i === 0 && block.type === "heading" && text.toLowerCase() === title.trim().toLowerCase()) continue;
      lines.push(text);
    }
    if (lines.length) return lines.join(" · ");
  }
  if (preview?.head) {
    const clean = preview.head.replace(/\s+/g, " ").trim();
    if (clean) return clean;
  }
  if (recent && (recent.kind === "page" || recent.kind === "database") && recent.excerpt) {
    return recent.excerpt;
  }
  return "";
}

type ShelfNoteRow = {
  id: string;
  title: string;
  updated: string;
  opened?: string | null;
  pinned?: string | null;
  look?: NoteSummary["look"];
};

function PhoneNotebookCard({
  note,
  excerpt,
  pinBusy,
  onOpen,
  onPin,
}: {
  note: ShelfNoteRow;
  excerpt: string;
  pinBusy: boolean;
  onOpen(id: string): void;
  onPin(id: string, next: boolean): void;
}) {
  const { t } = useI18n();
  const formatWhen = useRelativeShort();
  const title = note.title.trim() || t("notes.untitled.page");
  const pinned = Boolean(note.pinned);
  const cover = note.look?.cover;
  const coverImagePath = cover?.kind === "image" ? `/media/${cover.media}` : null;
  const coverImageUrl = useEtudeSrc(coverImagePath);
  const coverY = cover?.kind === "image" ? cover.y : 45;
  const presetCover =
    cover?.kind === "preset"
      ? (BANNER_PRESETS.find((x) => x.id === cover.id) ?? BANNER_PRESETS[0])
      : null;
  const hasCover = Boolean((cover?.kind === "image" && coverImageUrl) || presetCover);

  return (
    <div className={cn("home-p-note", hasCover ? "is-cover" : "is-plain")} data-phone-home-note={note.id}>
      <button type="button" className="home-p-note-btn" onClick={() => onOpen(note.id)}>
        {hasCover && (
          <span
            className="home-p-note-cover"
            aria-hidden="true"
            style={presetCover ? { background: presetCover.bg } : undefined}
          >
            {cover?.kind === "image" && coverImageUrl ? (
              <img
                src={coverImageUrl}
                alt=""
                draggable={false}
                style={{ objectPosition: `50% ${coverY}%` }}
              />
            ) : presetCover ? (
              <PatternSvg pattern={presetCover.pattern} ink={presetCover.ink} />
            ) : null}
          </span>
        )}
        <span className="home-p-note-body">
          {!hasCover && (
            <span className="home-p-note-kicker">
              <FileText className="size-[12px] shrink-0 opacity-75" strokeWidth={1.85} aria-hidden="true" />
              <span>{t("home.phone.noteKicker", { when: formatWhen(note.updated) })}</span>
            </span>
          )}
          <strong>{title}</strong>
          {excerpt && <span className="home-p-note-excerpt">{excerpt}</span>}
        </span>
      </button>
      <button
        type="button"
        className="home-p-note-pin"
        aria-pressed={pinned}
        aria-label={pinned ? t("notes.start.unpinAria", { title }) : t("notes.start.pinAria", { title })}
        disabled={pinBusy}
        onClick={() => {
          haptic("selection");
          onPin(note.id, !pinned);
        }}
      >
        <PhonePinIcon className="size-[13px]" active={pinned} />
      </button>
    </div>
  );
}

/** Customizable Notebook module: Cards rail, List rows, or Expanded stack with quick actions. */
export function PhoneNotebookRail({
  items,
  view,
  onChangeView,
  onOpenNote,
  onOpenNotebook,
  onCreateNote,
}: {
  items: HomeRecentItem[];
  view: PhoneHomeNotebookView;
  onChangeView(next: PhoneHomeNotebookView): void;
  onOpenNote(id: string): void;
  onOpenNotebook(): void;
  onCreateNote(): void;
}) {
  const { t } = useI18n();
  const formatWhen = useRelativeShort();
  const [attempt, setAttempt] = useState(0);
  const [notes, setNotes] = useState<NoteSummary[] | null>(null);
  const [notesUnavailable, setNotesUnavailable] = useState(false);
  const [previews, setPreviews] = useState<Map<string, NotePreview>>(new Map());
  const [busy, setBusy] = useState<Set<string>>(new Set());

  useEffect(() => {
    let live = true;
    void Promise.allSettled([api.pinnedNotes(), api.recentNotes(12)]).then(([pinsRes, recentRes]) => {
      if (!live) return;
      const merged = new Map<string, NoteSummary>();
      if (recentRes.status === "fulfilled") {
        for (const n of recentRes.value) merged.set(n.id, n);
      }
      if (pinsRes.status === "fulfilled") {
        for (const n of pinsRes.value) merged.set(n.id, n);
      }
      const failed = pinsRes.status === "rejected" || recentRes.status === "rejected";
      setNotesUnavailable(failed);
      setNotes((prev) => failed && prev?.length ? prev : [...merged.values()]);
    });
    return () => {
      live = false;
    };
  }, [items, attempt]);

  const recentById = useMemo(() => {
    const map = new Map<string, HomeRecentItem>();
    for (const item of items) {
      if (item.kind === "page" || item.kind === "database" || item.kind === "canvas" || item.kind === "pdf") {
        map.set(item.id, item);
      }
    }
    return map;
  }, [items]);

  const cards = useMemo<ShelfNoteRow[]>(() => {
    if (!notes) return [];
    const pins = notes
      .filter((n) => n.pinned)
      .sort((a, b) => (a.pinned ?? "").localeCompare(b.pinned ?? ""));
    const opened = notes
      .filter((n) => n.opened && !n.pinned && n.kind !== "folder")
      .sort((a, b) => (b.opened ?? "").localeCompare(a.opened ?? ""));
    const combined = homeShelfNotes(pins, items, opened, 10);
    const byId = new Map(notes.map((n) => [n.id, n]));
    return combined.map((entry) => {
      const full = byId.get(entry.id);
      return {
        id: entry.id,
        title: full?.title ?? entry.title,
        updated: full?.updated ?? entry.updated,
        opened: full?.opened,
        pinned: full?.pinned,
        look: full?.look,
      };
    });
  }, [notes, items]);

  const previewKey = cards.map((c) => `${c.id}@${c.updated}`).join(",");
  useEffect(() => {
    if (!cards.length) return;
    let live = true;
    void api.notePreviews(cards.map((c) => c.id)).then(
      (list) => live && setPreviews(new Map(list.map((p) => [p.id, p]))),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [previewKey]);

  const togglePin = async (id: string, next: boolean) => {
    if (busy.has(id)) return;
    setBusy((prev) => new Set(prev).add(id));
    try {
      const updated = await api.pinNote(id, next);
      setNotes((prev) => [...(prev ?? []).filter((n) => n.id !== id), updated]);
    } catch {
      // Keep previous pin state if save failed.
    } finally {
      setBusy((prev) => {
        const nextSet = new Set(prev);
        nextSet.delete(id);
        return nextSet;
      });
    }
  };

  return (
    <section className="home-p-mod" aria-label={t("notes.notebook")}>
      <div className="home-p-mod-head">
        <div className="home-p-head-left">
          <h2>{t("notes.notebook")}</h2>
          <button
            type="button"
            className="home-p-mod-add"
            aria-label={t("notes.menu.newPage")}
            title={t("notes.menu.newPage")}
            onClick={() => {
              haptic("light");
              onCreateNote();
            }}
          >
            <Plus className="size-[15px]" strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
        <div className="home-p-head-right">
          <PhoneSectionViewPicker
            sectionLabel={t("notes.notebook")}
            value={view}
            options={PHONE_HOME_VIEW_OPTIONS.notebook}
            onChange={onChangeView}
          />
          <button type="button" className="home-p-mod-link" onClick={onOpenNotebook}>
            {t("home.market.seeAll")}
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
      {!notes ? (
        <div
          className={view === "cards" ? "home-p-note-rail" : view === "list" ? "home-p-note-list" : "home-p-note-stack"}
          role="status"
          aria-label={t("decks.common.loading")}
        >
          {(view === "expanded" ? [0] : view === "cards" ? [0, 1] : [0, 1, 2]).map((i) => (
            <span key={i} className={cn("m-shimmer block shrink-0", view === "list" ? "my-2 h-[34px] rounded-[var(--et-r-sm)]" : "home-p-note")} />
          ))}
        </div>
      ) : !cards.length ? (
        <button
          type="button"
          className="home-p-note-empty"
          onClick={() => {
            haptic("light");
            if (notesUnavailable) {
              setNotes(null);
              setAttempt((n) => n + 1);
            } else onCreateNote();
          }}
        >
          <span className="home-p-note-empty-ic" aria-hidden="true">
            <PhonePenIcon className="size-[17px]" />
          </span>
          <span className="home-p-note-empty-copy">
            <strong>{notesUnavailable ? t("notes.graph.loadError") : t("home.phone.noNotes")}</strong>
            <small>{notesUnavailable ? t("home.error.tryAgain") : t("home.phone.noNotesHint")}</small>
          </span>
          <ChevronRight className="size-[15px] shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      ) : view === "list" ? (
        <div className="home-p-note-list">
          {cards.slice(0, 6).map((note) => (
            <button
              key={note.id}
              type="button"
              className="home-p-note-row"
              onClick={() => {
                haptic("light");
                onOpenNote(note.id);
              }}
            >
              {note.pinned ? (
                <PhonePinIcon className="size-[17px] shrink-0" />
              ) : (
                <FileText className="size-[17px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span className="home-p-note-row-main">
                <strong>{note.title.trim() || t("notes.untitled.page")}</strong>
                {note.updated && <small>{formatWhen(note.updated)}</small>}
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground/65" aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : (
        <div
          className={cn(view === "expanded" ? "home-p-note-stack" : "home-p-note-rail")}
          data-no-swipe={view === "expanded" ? undefined : ""}
        >
          {cards.map((note) => (
            <PhoneNotebookCard
              key={note.id}
              note={note}
              excerpt={excerptFromPreview(note.title, previews.get(note.id), recentById.get(note.id))}
              pinBusy={busy.has(note.id)}
              onOpen={onOpenNote}
              onPin={(id, next) => void togglePin(id, next)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

const HOME_DIAL_C = 118;
const HOME_DIAL_RIN = 78;
const HOME_DIAL_ROUT = 96;
const HOME_DIAL_TICKS = Array.from({ length: 60 }, (_, i) => {
  const deg = i * 6;
  const major = i % 5 === 0;
  const [x0, y0] = dialPolar(HOME_DIAL_C, HOME_DIAL_C, deg, 108);
  const [x1, y1] = dialPolar(HOME_DIAL_C, HOME_DIAL_C, deg, major ? 102 : 105);
  return { i, major, x0, y0, x1, y1 };
});

function readPhoneCalendarDone(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(PHONE_CAL_DONE_KEY) ?? "[]");
    if (Array.isArray(raw)) return new Set(raw.filter((v): v is string => typeof v === "string"));
  } catch {}
  return new Set();
}

function writePhoneCalendarDone(keys: ReadonlySet<string>): void {
  try {
    localStorage.setItem(PHONE_CAL_DONE_KEY, JSON.stringify([...keys].slice(-400)));
  } catch {}
}

function buildHomeTimedEntries(events: CalendarOccurrence[], targetDayKey: string): PhoneTimedEntry[] {
  const base = fromDayKey(targetDayKey);
  const dayStart = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 0, 0, 0, 0).getTime();
  const dayEnd = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1, 0, 0, 0, 0).getTime();
  const out: PhoneTimedEntry[] = [];
  for (const ev of events) {
    if (ev.allDay || ev.status === "cancelled") continue;
    const sMs = Date.parse(ev.startAt);
    const eMs = Date.parse(ev.endAt);
    if (!Number.isFinite(sMs) || !Number.isFinite(eMs)) continue;
    const isMoment = eMs <= sMs;
    if (isMoment) {
      if (sMs < dayStart || sMs >= dayEnd) continue;
    } else if (eMs <= dayStart || sMs >= dayEnd) {
      continue;
    }
    const sDate = new Date(Math.max(sMs, dayStart));
    const startMin = sMs <= dayStart ? 0 : sDate.getHours() * 60 + sDate.getMinutes();
    const endMin = isMoment
      ? startMin
      : eMs >= dayEnd
        ? 24 * 60
        : (() => {
            const eDate = new Date(eMs);
            return Math.max(startMin + 15, eDate.getHours() * 60 + eDate.getMinutes());
          })();
    out.push({
      key: `${ev.id}:${ev.occurrenceKey}`,
      event: ev,
      startMin,
      endMin,
      isMoment,
      durationMin: isMoment ? 0 : Math.max(15, endMin - startMin),
    });
  }
  out.sort((a, b) => a.startMin - b.startMin || a.durationMin - b.durationMin || a.event.title.localeCompare(b.event.title));
  return out;
}

/** Monochrome customizable Agenda module: Week strip, Day Dial Ring, Full Month, or Today's Activities. */
export function PhoneAgendaModule({
  summary,
  view,
  onChangeView,
  onOpenAgenda,
  onOpenNote,
  onStudyDeck,
}: {
  summary: HomeSummary;
  view: PhoneHomeAgendaView;
  onChangeView(next: PhoneHomeAgendaView): void;
  onOpenAgenda(day: string): void;
  onOpenNote(id: string): void;
  onStudyDeck(deck: string): void;
}) {
  const { t, fmtDate, fmtTime, fmtNumber } = useI18n();
  const today = useMemo(() => dayKey(new Date()), []);
  const [selected, setSelected] = useState<string>(today);
  const [monthAnchor, setMonthAnchor] = useState<Date>(() => fromDayKey(today));
  const [doneKeys, setDoneKeys] = useState<Set<string>>(readPhoneCalendarDone);
  const [dialSelectedKey, setDialSelectedKey] = useState<string | null>(null);

  const playTodoPop = (box: HTMLElement | null, row: HTMLElement | null, checked: boolean) => {
    primeSounds();
    playSound("tick", checked ? { step: 0 } : { step: -5, gain: 0.45 });
    if (!box || prefersReducedMotion() || document.documentElement.dataset.reduceMotion === "on") return;
    const SPRING = "cubic-bezier(.3,1.6,.5,1)";
    const EOUT = "cubic-bezier(.2,.75,.25,1)";
    const mark = box.querySelector<HTMLElement>(".home-p-event-check-mark");
    if (checked) {
      box.animate(
        [{ transform: "scale(1)" }, { transform: "scale(.75)", offset: 0.3 }, { transform: "scale(1.18)", offset: 0.65 }, { transform: "scale(1)" }],
        { duration: 420, easing: "ease-out" },
      );
      box.animate([{ transform: "scale(0)" }, { transform: "scale(1)" }], {
        duration: 300,
        easing: SPRING,
        pseudoElement: "::before",
      });
      mark?.animate(
        [
          { transform: "translateY(-1px) rotate(-45deg) scale(0)", opacity: 0 },
          { transform: "translateY(-1px) rotate(-45deg) scale(1)", opacity: 1 },
        ],
        { duration: 220, delay: 110, easing: SPRING, fill: "backwards" },
      );
      const r = box.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const spawn = (cls: string, w: number, h: number) => {
        const s = document.createElement("span");
        s.className = "todo-fx " + cls;
        Object.assign(s.style, { left: `${x - w / 2}px`, top: `${y - h / 2}px`, width: `${w}px`, height: `${h}px` });
        document.body.appendChild(s);
        return s;
      };
      const ring = spawn("todo-ring", r.width, r.height);
      ring.animate(
        [{ transform: "scale(1)", opacity: 0.7 }, { transform: "scale(2.4)", opacity: 0 }],
        { duration: 520, easing: "ease-out" },
      ).onfinish = () => ring.remove();
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + Math.random() * 0.4;
        const dist = 20 + Math.random() * 9;
        const from = r.width / 2 + 1;
        const sp = spawn(`todo-spark s${i % 3}`, 5, 5);
        const at = (d: number) => `translate(${Math.cos(ang) * d}px,${Math.sin(ang) * d}px)`;
        sp.animate(
          [{ transform: `${at(from)} scale(1.2)`, opacity: 1 }, { transform: `${at(dist)} scale(0)`, opacity: 0.9 }],
          { duration: 520 + Math.random() * 120, easing: EOUT },
        ).onfinish = () => sp.remove();
      }
      const label = row?.querySelector<HTMLElement>(".home-p-event > span");
      label?.animate(
        [{ transform: "translateX(0)" }, { transform: "translateX(3px)" }, { transform: "translateX(0)" }],
        { duration: 320, easing: "ease-out" },
      );
    } else {
      box.animate([{ transform: "scale(1)" }, { transform: "scale(.9)" }, { transform: "scale(1)" }], { duration: 200 });
      box.animate([{ transform: "scale(1)" }, { transform: "scale(0)" }], {
        duration: 180,
        easing: "ease-in",
        pseudoElement: "::before",
      });
      mark?.animate(
        [
          { transform: "translateY(-1px) rotate(-45deg) scale(1)", opacity: 1 },
          { transform: "translateY(-1px) rotate(-45deg) scale(0)", opacity: 0 },
        ],
        { duration: 140, easing: "ease-in" },
      );
    }
  };

  const toggleDone = (doneKey: string, box?: HTMLElement | null) => {
    haptic("selection");
    const willCheck = !doneKeys.has(doneKey);
    setDoneKeys((prev) => {
      const next = new Set(prev);
      if (next.has(doneKey)) next.delete(doneKey);
      else next.add(doneKey);
      writePhoneCalendarDone(next);
      return next;
    });
    playTodoPop(box ?? null, box?.closest<HTMLElement>(".home-p-event-row") ?? null, willCheck);
  };

  const weekDays = useMemo(() => {
    const start = startOfWeek(fromDayKey(today), 1);
    return Array.from({ length: 7 }, (_, i) => {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      return { date, key: dayKey(date) };
    });
  }, [today]);

  const monthDays = useMemo(
    () => dynamicMonthWeeks(monthAnchor.getFullYear(), monthAnchor.getMonth(), 1).days,
    [monthAnchor],
  );

  const { startDay, endDay } = useMemo(() => {
    if (view === "month" && monthDays.length > 0) {
      const first = monthDays[0];
      const last = monthDays[monthDays.length - 1];
      return { startDay: dayKey(first), endDay: addDaysKey(dayKey(last), 1) };
    }
    return { startDay: weekDays[0].key, endDay: addDaysKey(weekDays[6].key, 1) };
  }, [view, monthDays, weekDays]);

  const [snapshot, setSnapshot] = useState<(HomeMonth & { startDay: string; endDay: string }) | null>(null);
  const loaded = snapshot?.startDay === startDay && snapshot.endDay === endDay ? snapshot : null;
  useEffect(() => {
    let live = true;
    const start = fromDayKey(startDay).toISOString();
    const end = fromDayKey(endDay).toISOString();
    void Promise.allSettled([
      Promise.all([api.calendars(), api.calendarEvents({ start, end, forecast: false })]),
      api.agenda(true),
    ]).then(([calendar, agenda]) => {
      if (!live) return;
      setSnapshot({
        startDay, endDay,
        calendar: calendar.status === "fulfilled"
          ? { calendars: calendar.value[0], events: calendar.value[1].events }
          : undefined,
        agenda: agenda.status === "fulfilled" ? agenda.value.items : undefined,
      });
    });
    return () => {
      live = false;
    };
  }, [startDay, endDay, summary]);

  const days = useMemo(
    () => homeCalendarDays({ startDay, endDay }, loaded ?? {}, summary.upcoming),
    [startDay, endDay, loaded, summary.upcoming],
  );
  const activeDay = view === "ring" || view === "activities" ? today : selected;
  const rows = days.get(activeDay) ?? [];

  const visibleEvents = useMemo(() => {
    if (!loaded?.calendar) return [];
    const vis = new Set(loaded.calendar.calendars.filter((c) => c.visible).map((c) => c.id));
    return loaded.calendar.events.filter((e) => vis.has(e.calendarId));
  }, [loaded]);

  const todayTimed = useMemo(
    () => buildHomeTimedEntries(visibleEvents, today),
    [visibleEvents, today],
  );
  const dialSegs = useMemo(() => computeDialSegments(todayTimed, doneKeys), [todayTimed, doneKeys]);
  const dialChosen = useMemo(
    () => dialSegs.find((s) => s.key === dialSelectedKey) ?? null,
    [dialSegs, dialSelectedKey],
  );
  const dialFocus = dialChosen ?? dialSegs.find((s) => s.isNext) ?? null;
  const dialPip = dialFocus ? dialPolar(HOME_DIAL_C, HOME_DIAL_C, dialFocus.mid, HOME_DIAL_RIN - 6) : null;
  const dialTotalM = useMemo(() => dialSegs.reduce((acc, s) => acc + s.mins, 0), [dialSegs]);
  const dialDoneM = useMemo(
    () => dialSegs.filter((s) => s.done).reduce((acc, s) => acc + s.mins, 0),
    [dialSegs],
  );
  const dialPct = dialTotalM ? Math.round((dialDoneM / dialTotalM) * 100) : 0;
  const dialNextSeg = dialSegs.find((s) => !s.done) ?? null;
  const dialShortNext = dialNextSeg
    ? dialNextSeg.entry.event.title.includes(":")
      ? dialNextSeg.entry.event.title.split(":")[1].trim()
      : dialNextSeg.entry.event.title.split(" ")[0]
    : t("home.phone.ringAllDone");

  const timeOf = (item: (typeof rows)[number]): string => {
    if (item.kind !== "task" && item.at) {
      return fmtTime(item.at, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    }
    if (item.kind === "event" && item.timeLabel) return item.timeLabel;
    if (item.kind === "exam") return t("decks.agenda.kindExam");
    if (item.kind === "task") return t("home.upcoming.sourceTask");
    return t("home.phone.allDay");
  };

  // The calendar's name only helps when more than one is on screen.
  const manyCalendars = (loaded?.calendar?.calendars.filter((c) => c.visible).length ?? 0) > 1;
  const subtitleOf = (item: (typeof rows)[number]): string | null => {
    if (item.kind === "event") return item.location || (manyCalendars ? item.calendarName : null) || null;
    if (item.kind === "task") return item.boardTitle || null;
    return item.unseen
      ? t("home.upcoming.unseenCards", { count: item.unseen, n: fmtNumber(item.unseen) })
      : t("home.upcoming.cardsTotal", { count: item.cards, n: fmtNumber(item.cards) });
  };

  const openItem = (item: (typeof rows)[number], day: string) => {
    haptic("light");
    if (item.kind === "exam") onStudyDeck(item.deck);
    else if (item.kind === "task") onOpenNote(item.noteId);
    else onOpenAgenda(day);
  };

  const renderRows = (list: typeof rows, dayForList: string) => (
    <div className="home-p-agenda-list" aria-live="polite" aria-busy={!loaded && !list.length}>
      {list.length > 0 ? (
        list.map((item) => {
          const sub = subtitleOf(item);
          const occ = item.kind === "event" && !item.allDay && item.at ? item.occurrence : undefined;
          const doneKey = occ ? `${occ.id}:${occ.occurrenceKey}` : null;
          const isDone = doneKey ? doneKeys.has(doneKey) : false;
          return (
            <div key={item.id} className={cn("home-p-event-row", isDone && "is-done")}>
              <button
                type="button"
                className="home-p-event"
                onClick={() => openItem(item, dayForList)}
              >
                <time className="tabular-nums">{timeOf(item)}</time>
                <i className="home-p-event-slot" aria-hidden="true">{!doneKey && <i className="home-p-event-dot" />}</i>
                <span>
                  <strong className="block truncate font-[500] text-foreground">{item.title}</strong>
                  {sub && <small className="truncate">{sub}</small>}
                </span>
              </button>
              {doneKey && (
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={isDone}
                  aria-label={t(isDone ? "home.phone.markUndoneAria" : "home.phone.markDoneAria", { title: item.title })}
                  className={cn("home-p-event-check", isDone && "is-checked")}
                  onClick={(e) => toggleDone(doneKey, e.currentTarget)}
                >
                  <span className="home-p-event-check-mark" aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })
      ) : !loaded ? (
        <AgendaPlaceholderRows />
      ) : (
        <p className="home-p-agenda-empty">
          {loaded.calendar ? t("home.calendar.empty") : t("home.calendar.unavailable")}
        </p>
      )}
    </div>
  );

  const monthHeading = useMemo(() => {
    const raw = fmtDate(monthAnchor, { month: "long", year: "numeric" });
    return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : "";
  }, [fmtDate, monthAnchor]);

  const monthWeekdayLabels = useMemo(
    () =>
      weekDays.map(({ date }) =>
        fmtDate(date, { weekday: "narrow" }).toUpperCase(),
      ),
    [fmtDate, weekDays],
  );

  // The list below the grid always belongs to the month on screen.
  const stepMonth = (delta: number) => {
    haptic("selection");
    const next = new Date(monthAnchor.getFullYear(), monthAnchor.getMonth() + delta, 1);
    const now = fromDayKey(today);
    const isCurrent = next.getFullYear() === now.getFullYear() && next.getMonth() === now.getMonth();
    setMonthAnchor(next);
    setSelected(isCurrent ? today : dayKey(next));
  };

  return (
    <section className="home-p-mod" aria-label={t("shell.nav.agenda")} data-home-agenda-view={view}>
      <div className="home-p-mod-head">
        <h2>{t("shell.nav.agenda")}</h2>
        <div className="home-p-head-right">
          <PhoneSectionViewPicker
            sectionLabel={t("shell.nav.agenda")}
            value={view}
            options={PHONE_HOME_VIEW_OPTIONS.agenda}
            onChange={onChangeView}
          />
          <button type="button" className="home-p-mod-link" onClick={() => onOpenAgenda(activeDay)}>
            {t("home.market.seeAll")}
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {view === "week" && (
        <>
          <div className="home-p-week" role="group" aria-label={t("shell.nav.agenda")}>
            {weekDays.map(({ date, key }) => {
              const busy = (days.get(key)?.length ?? 0) > 0;
              const isToday = key === today;
              const isSelected = key === selected;
              const weekday = fmtDate(date, { weekday: "short" }).replace(/\.$/, "");
              return (
                <button
                  key={key}
                  type="button"
                  className={cn("home-p-day", busy && "is-busy")}
                  aria-current={isToday ? "date" : undefined}
                  aria-pressed={isSelected}
                  onClick={() => {
                    haptic("selection");
                    setSelected(key);
                  }}
                >
                  <span>{weekday}</span>
                  <b className="tabular-nums">{fmtNumber(date.getDate())}</b>
                  <i aria-hidden="true" />
                </button>
              );
            })}
          </div>
          {renderRows(rows, selected)}
        </>
      )}

      {view === "ring" && (
        <>
          <div className="home-p-dial" data-home-day-dial>
            <svg
              className="home-p-dial-face"
              width={236}
              height={236}
              viewBox="0 0 236 236"
              role="group"
              aria-label={t("home.phone.ringAria")}
            >
              {HOME_DIAL_TICKS.map((tk) => (
                <line
                  key={tk.i}
                  x1={tk.x0.toFixed(1)}
                  y1={tk.y0.toFixed(1)}
                  x2={tk.x1.toFixed(1)}
                  y2={tk.y1.toFixed(1)}
                  stroke="currentColor"
                  opacity={tk.major ? 0.2 : 0.08}
                  strokeWidth={1}
                />
              ))}
              {!dialSegs.length && (
                <circle
                  cx={HOME_DIAL_C}
                  cy={HOME_DIAL_C}
                  r={(HOME_DIAL_RIN + HOME_DIAL_ROUT) / 2}
                  fill="none"
                  stroke="var(--phone-rule, var(--et-hairline))"
                  strokeWidth={HOME_DIAL_ROUT - HOME_DIAL_RIN}
                />
              )}
              {dialSegs.map((seg) => {
                const isSel = dialSelectedKey === seg.key;
                const d = dialSectorPath(HOME_DIAL_C, HOME_DIAL_C, HOME_DIAL_RIN, HOME_DIAL_ROUT, seg.a0, seg.a1);
                const fill = seg.done
                  ? "var(--foreground)"
                  : isSel || seg.isNext
                    ? "var(--home-dial-next)"
                    : "var(--home-dial-slot)";
                const stroke = seg.done
                  ? "none"
                  : isSel || seg.isNext
                    ? "var(--home-dial-next-stroke)"
                    : "var(--home-dial-slot-stroke)";
                return (
                  <path
                    key={seg.key}
                    className="home-p-dial-slice"
                    d={d}
                    fill={fill}
                    fillRule="evenodd"
                    stroke={stroke}
                    strokeWidth={1}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSel}
                    aria-label={`${seg.entry.event.title}${seg.done ? `, ${t("decks.common.done")}` : ""}`}
                    onClick={() => {
                      haptic("selection");
                      setDialSelectedKey(isSel ? null : seg.key);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setDialSelectedKey(isSel ? null : seg.key);
                      }
                    }}
                  />
                );
              })}
              {dialPip && (
                <circle cx={dialPip[0].toFixed(1)} cy={dialPip[1].toFixed(1)} r={2.5} fill="var(--foreground)" />
              )}
            </svg>
            <div className="home-p-dial-center" aria-live="polite">
              {!loaded ? (
                <span className="m-shimmer h-5 w-24 rounded-[5px]" role="status" aria-label={t("decks.common.loading")} />
              ) : !loaded.calendar ? (
                <span className="text-sm text-muted-foreground">{t("home.calendar.unavailable")}</span>
              ) : dialChosen ? (
                <button
                  type="button"
                  className="home-p-dial-readout"
                  onClick={() => onOpenAgenda(today)}
                >
                  <time className="tabular-nums">
                    {dialChosen.entry.isMoment
                      ? formatClock24(dialChosen.entry.startMin)
                      : `${formatClock24(dialChosen.entry.startMin)} – ${formatClock24(dialChosen.entry.endMin)}`}
                  </time>
                  <strong>{dialChosen.entry.event.title}</strong>
                  <span>{dialChosen.done ? t("decks.common.done") : t("home.phone.ringShare", { percent: fmtNumber(dialChosen.pct) })}</span>
                </button>
              ) : (
                <div className="home-p-dial-readout">
                  <small className="tabular-nums">{t("home.phone.ringPercent", { percent: fmtNumber(dialPct) })}</small>
                  <strong className="is-metric tabular-nums">
                    {dialTotalM === 0
                      ? t("home.phone.ringOpen")
                      : dialDoneM > 0
                        ? formatDurationCompact(dialDoneM)
                        : formatDurationCompact(dialTotalM)}
                  </strong>
                  <span>
                    {dialTotalM === 0
                      ? t("home.phone.ringNoBlocks")
                      : dialDoneM > 0
                        ? t("home.phone.ringOf", { total: formatDurationCompact(dialTotalM), next: dialShortNext })
                        : t("home.phone.ringBlocks", { count: dialSegs.length, n: fmtNumber(dialSegs.length), next: dialShortNext })}
                  </span>
                </div>
              )}
            </div>
          </div>
          {renderRows(rows, today)}
        </>
      )}

      {view === "month" && (
        <>
          <div className="home-p-month-bar">
            <span className="home-p-month-label">{monthHeading}</span>
            <div className="home-p-month-nav">
              <button
                type="button"
                className="home-p-month-today"
                onClick={() => {
                  haptic("light");
                  setSelected(today);
                  setMonthAnchor(fromDayKey(today));
                }}
              >
                {t("home.upcoming.today")}
              </button>
              <button
                type="button"
                className="home-p-month-step"
                aria-label={t("home.calendar.previousMonth")}
                onClick={() => stepMonth(-1)}
              >
                <ChevronLeft className="size-[18px]" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="home-p-month-step"
                aria-label={t("home.calendar.nextMonth")}
                onClick={() => stepMonth(1)}
              >
                <ChevronRight className="size-[18px]" strokeWidth={1.75} />
              </button>
            </div>
          </div>
          <div className="home-p-month-wk" aria-hidden="true">
            {monthWeekdayLabels.map((lbl, idx) => (
              <span key={idx}>{lbl}</span>
            ))}
          </div>
          <div className="home-p-month-grid" role="grid" aria-label={monthHeading}>
            {monthDays.map((date) => {
              const key = dayKey(date);
              if (date.getMonth() !== monthAnchor.getMonth()) return <span key={key} aria-hidden="true" />;
              const busy = (days.get(key)?.length ?? 0) > 0;
              const isToday = key === today;
              const isSelected = key === selected;
              return (
                <button
                  key={key}
                  type="button"
                  className={cn("home-p-month-cell", busy && "is-busy")}
                  aria-current={isToday ? "date" : undefined}
                  aria-pressed={isSelected}
                  onClick={() => {
                    haptic("selection");
                    setSelected(key);
                  }}
                >
                  <b className="tabular-nums">{fmtNumber(date.getDate())}</b>
                  <i aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <div className="home-p-month-divider" />
          {renderRows(rows, selected)}
        </>
      )}

      {view === "activities" && renderRows(rows, today)}
    </section>
  );
}

/** Monochrome inline Etudex bar + recent thread + prefill-only starter chips (never auto-sends). */
export function PhoneEtudexModule({
  chatItem,
  view,
  onChangeView,
  onPrefillAsk,
}: {
  chatItem: Extract<HomeRecentItem, { kind: "chat" }> | null;
  view: PhoneHomeEtudexView;
  onChangeView(next: PhoneHomeEtudexView): void;
  onPrefillAsk(prompt: string, opts?: { convId?: string | null }): void;
}) {
  const { t } = useI18n();
  const formatWhen = useRelativeShort();
  return (
    <section className="home-p-mod" aria-label={t("shell.nav.agents")}>
      <div className="home-p-mod-head">
        <h2>{t("shell.nav.agents")}</h2>
        <div className="home-p-head-right">
          <PhoneSectionViewPicker
            sectionLabel={t("shell.nav.agents")}
            value={view}
            options={PHONE_HOME_VIEW_OPTIONS.etudex}
            onChange={onChangeView}
          />
          <button type="button" className="home-p-mod-link" onClick={() => onPrefillAsk("")}>
            {t("home.market.seeAll")}
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
      <button type="button" className="home-p-ask-bar" onClick={() => onPrefillAsk("")}>
        <Logo className="size-5 shrink-0 text-current" />
        <span className="home-p-ask-ph">{t("home.phone.askPlaceholder")}</span>
        <Mic className="size-[17px] shrink-0 text-[var(--phone-sub)]" strokeWidth={1.75} aria-hidden="true" />
        <span className="home-p-ask-pill" aria-hidden="true">
          <ArrowUp className="size-[15px]" strokeWidth={2.2} />
        </span>
      </button>
      {view !== "minimal" && !chatItem && (
        <p className="my-3 text-[14px] leading-[1.5] text-[var(--phone-sub)]">{t("home.phone.askHint")}</p>
      )}
      {view !== "minimal" && chatItem && (
        <button
          type="button"
          className="home-p-ask-thread"
          onClick={() => onPrefillAsk("", { convId: chatItem.id })}
        >
          <span className="home-p-ask-dot" aria-hidden="true" />
          <span className="home-p-ask-resume">
            <strong>{chatItem.title}</strong>
            {` · ${formatWhen(chatItem.updatedAt)}`}
          </span>
          <ChevronRight className="size-[15px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
      {view === "starters" && (
        <div className="home-p-ask-chips" data-no-swipe="">
          <button
            type="button"
            className="home-p-ask-chip"
            onClick={() => onPrefillAsk(t("agent.starter.quizWeak"))}
          >
            {t("agent.starter.quizWeakShort")}
          </button>
          <button
            type="button"
            className="home-p-ask-chip"
            onClick={() => onPrefillAsk(t("agent.starter.notesToCards"))}
          >
            {t("agent.starter.notesToCardsShort")}
          </button>
          <button
            type="button"
            className="home-p-ask-chip"
            onClick={() => onPrefillAsk(t("agent.starter.explainVisual"))}
          >
            {t("agent.starter.explainVisualShort")}
          </button>
        </div>
      )}
    </section>
  );
}

/** Optional Quick Capture module toggled from Customize Today: 4-tile Strip or compact Pills. */
export function PhoneQuickCaptureModule({
  view,
  onChangeView,
  onCard,
  onNote,
  onAgenda,
  onImport,
}: {
  view: PhoneHomeCaptureView;
  onChangeView(next: PhoneHomeCaptureView): void;
  onCard(): void;
  onNote(): void;
  onAgenda(): void;
  onImport(): void;
}) {
  const { t } = useI18n();
  const title = t("home.phone.capture");
  const actions = [
    { id: "card", Icon: PhoneCardGlyph, tile: "home.actions.card", row: "home.phone.newCard", onClick: onCard },
    { id: "note", Icon: PhonePenIcon, tile: "home.actions.note", row: "home.notesOnly.newNote", onClick: onNote },
    { id: "agenda", Icon: PhoneAgendaIcon, tile: "shell.nav.agenda", row: "home.phone.newEvent", onClick: onAgenda },
    { id: "import", Icon: PhoneImportIcon, tile: "decks.common.import", row: "home.blank.pathImportTitle", onClick: onImport },
  ];
  return (
    <section className="home-p-mod" aria-label={title}>
      <div className="home-p-mod-head">
        <h2>{title}</h2>
        <div className="home-p-head-right">
          <PhoneSectionViewPicker
            sectionLabel={title}
            value={view}
            options={PHONE_HOME_VIEW_OPTIONS.capture}
            onChange={onChangeView}
          />
        </div>
      </div>
      {view === "pills" ? (
        <div className="home-p-quick-list">
          {actions.map(({ id, Icon, row, onClick }) => (
            <button key={id} type="button" className="home-p-quick-row" onClick={onClick}>
              <Icon />
              <span>{t(row)}</span>
              <ChevronRight className="size-[15px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : (
        <div className="home-p-quick-strip">
          {actions.map(({ id, Icon, tile, onClick }) => (
            <button key={id} type="button" onClick={onClick}>
              <Icon className="size-[18px]" />
              <span>{t(tile)}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/** Simplified Customize Today sheet: 5 draggable module toggles (Full/Compact), zero preset tabs. */
export function CustomizeTodaySheet({
  open,
  onClose,
  modules,
  onChange,
  onReset,
}: {
  open: boolean;
  onClose(): void;
  modules: PhoneHomeModule[];
  onChange(next: PhoneHomeModule[]): void;
  onReset(): void;
}) {
  const { t } = useI18n();
  const presence = usePresence(open, EXIT_MS.drawer);
  const sheet = useSheetDetent({ open, onClose });
  const listRef = useRef<HTMLDivElement>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragDy, setDragDy] = useState(0);
  const [targetIdx, setTargetIdx] = useState<number | null>(null);
  const dragMeta = useRef<{ from: number; startY: number; rowH: number; rects: DOMRect[]; target: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!presence.mounted || typeof document === "undefined") return null;

  const metaFor: Record<PhoneHomeModuleId, { label: string; desc: string }> = {
    flashcards: { label: t("home.phone.flashcards"), desc: t("home.phone.descFlashcards") },
    agenda: { label: t("shell.nav.agenda"), desc: t("home.phone.descAgenda") },
    notebook: { label: t("notes.notebook"), desc: t("home.phone.descNotebook") },
    etudex: { label: t("shell.nav.agents"), desc: t("home.phone.descEtudex") },
    capture: { label: t("home.phone.capture"), desc: t("home.phone.descCapture") },
  };

  const moveItem = (from: number, to: number) => {
    if (from === to || to < 0 || to >= modules.length) return;
    const next = [...modules];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next);
  };

  const startDrag = (idx: number, e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button && e.button !== 0) return;
    const list = listRef.current;
    if (!list) return;
    e.preventDefault();
    e.stopPropagation();
    const rows = [...list.querySelectorAll<HTMLElement>("[data-cust-row]")];
    const rects = rows.map((r) => r.getBoundingClientRect());
    const rowH = rects[idx]?.height || 60;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer capture failures.
    }
    dragMeta.current = { from: idx, startY: e.clientY, rowH, rects, target: idx };
    setDragIdx(idx);
    setTargetIdx(idx);
    setDragDy(0);
    haptic("light");
  };

  const moveDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragMeta.current;
    if (!d) return;
    const dy = e.clientY - d.startY;
    setDragDy(dy);
    const centerY = d.rects[d.from].top + d.rowH / 2 + dy;
    let nextTarget = d.from;
    for (let i = 0; i < d.rects.length; i++) {
      const mid = d.rects[i].top + d.rects[i].height / 2;
      if (d.from < i && centerY > mid) nextTarget = i;
      if (d.from > i && centerY < mid) {
        nextTarget = i;
        break;
      }
    }
    if (nextTarget !== d.target) {
      d.target = nextTarget;
      setTargetIdx(nextTarget);
      haptic("selection");
    }
  };

  const endDrag = () => {
    const d = dragMeta.current;
    dragMeta.current = null;
    setDragIdx(null);
    setTargetIdx(null);
    setDragDy(0);
    if (d && d.target !== d.from) {
      moveItem(d.from, d.target);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-label={t("home.phone.customize")}
      data-state={presence.state}
      data-closing={presence.closing ? "" : undefined}
      aria-hidden={presence.closing || undefined}
      inert={presence.closing || undefined}
    >
      <div
        className="m-scrim-in score-scrim absolute inset-0"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onClick={presence.closing ? undefined : onClose}
      />
      <div
        ref={sheet.ref}
        className="m-glass-sheet-in score-sheet absolute inset-x-0 bottom-0 flex max-h-[84dvh] flex-col overflow-hidden rounded-t-[var(--et-r-sheet)] border-t px-5 pb-[max(34px,env(safe-area-inset-bottom))]"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onAnimationEnd={presence.onAnimationEnd}
        style={presence.closing ? undefined : sheet.style}
        {...sheet.handlers}
      >
        <div data-grab className="flex h-6 shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing">
          <span className="h-1 w-9 rounded-full bg-foreground/22" />
        </div>
        <header className="home-cust-bar shrink-0">
          <button
            type="button"
            className="home-cust-btn is-quiet"
            onClick={() => {
              haptic("light");
              onReset();
            }}
          >
            {t("editor.common.reset")}
          </button>
          <h2 data-grab className="cursor-grab touch-none active:cursor-grabbing">{t("home.phone.customize")}</h2>
          <button
            type="button"
            className="home-cust-btn"
            onClick={() => {
              haptic("light");
              onClose();
            }}
          >
            {t("decks.common.done")}
          </button>
        </header>
        <div className="home-cust-caption">{t("home.phone.customizeHint")}</div>
        <div ref={listRef} className="home-cust-list min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {modules.map((mod, idx) => {
            const info = metaFor[mod.id];
            const viewOpts = PHONE_HOME_VIEW_OPTIONS[mod.id] as readonly PhoneHomeViewOption[];
            const dragging = dragIdx === idx;
            let shift = 0;
            if (dragIdx !== null && targetIdx !== null && dragIdx !== idx && dragMeta.current) {
              if (dragIdx < targetIdx && idx > dragIdx && idx <= targetIdx) shift = -dragMeta.current.rowH;
              else if (dragIdx > targetIdx && idx >= targetIdx && idx < dragIdx) shift = dragMeta.current.rowH;
            }
            const rowStyle: React.CSSProperties | undefined = dragging
              ? { transform: `translate3d(0, ${Math.round(dragDy)}px, 0) scale(1.015)` }
              : shift
                ? { transform: `translate3d(0, ${Math.round(shift)}px, 0)` }
                : undefined;

            return (
              <div
                key={mod.id}
                data-cust-row=""
                className={cn("home-cust-row", !mod.enabled && "is-off", dragging && "is-dragging")}
                style={rowStyle}
              >
                <div className="home-cust-top">
                  <button
                    type="button"
                    className="home-cust-grip"
                    aria-label={`${t("decks.list.dropReorder")} ${info.label}`}
                    onPointerDown={(e) => startDrag(idx, e)}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowUp") {
                        e.preventDefault();
                        moveItem(idx, idx - 1);
                      } else if (e.key === "ArrowDown") {
                        e.preventDefault();
                        moveItem(idx, idx + 1);
                      }
                    }}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="size-[19px]" aria-hidden="true">
                      <path d="M3.5 7.5h17M3.5 12h17M3.5 16.5h17" />
                    </svg>
                  </button>
                  <div className="home-cust-meta">
                    <strong>{info.label}</strong>
                    <small>{info.desc}</small>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={mod.enabled}
                    aria-label={info.label}
                    className="phone-switch"
                    onClick={() => {
                      haptic("selection");
                      onChange(
                        modules.map((m, i) => (i === idx ? { ...m, enabled: !m.enabled } : m)),
                      );
                    }}
                  >
                    <i aria-hidden="true" />
                  </button>
                </div>
                {mod.enabled && viewOpts.length > 1 && (
                  <div
                    className="home-cust-views"
                    role="radiogroup"
                    aria-label={t("home.phone.viewsAria", { section: info.label })}
                    data-no-swipe=""
                  >
                    {viewOpts.map((opt) => {
                      const active = mod.view === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={cn("home-cust-view-pill", active && "is-active")}
                          onClick={() => {
                            haptic("selection");
                            onChange(
                              modules.map((m, i) =>
                                i === idx
                                  ? {
                                      ...m,
                                      view: opt.id as PhoneHomeModuleView,
                                      size: sizeForModuleView(m.id, opt.id as PhoneHomeModuleView),
                                    }
                                  : m,
                              ),
                            );
                          }}
                        >
                          {t(opt.label)}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}
