import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { editorialSkinUrl, skinUrl } from "@/lib/deck-skins";
import { useI18n } from "@/lib/i18n";
import { useEtudeSrc } from "@/lib/local-url";
import type { HomeDeckRow } from "@/lib/home";
import { cn } from "@/lib/utils";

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
export function useRelativeShort() {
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

/** Three agenda rows with the same columns and heights as the loaded list. */
export function AgendaPlaceholderRows() {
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

export const enc = encodeURIComponent;
