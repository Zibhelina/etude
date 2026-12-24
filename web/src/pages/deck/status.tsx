import { useVisibleInterval } from "@/lib/use-visible-interval";
import { useEffect, useState } from "react";
import { CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDeadline } from "@/components/deck-options";
import { api, type LearnerSummary } from "@/lib/api";
import { fmtNumber, t as tr, useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { Block, Section } from "@/components/page";

export const enc = encodeURIComponent;
export const quoteQuery = (s: string) => (!s || /[\s()"\\]/.test(s) ? `"${s.replace(/([\\"])/g, "\\$1")}"` : s);
export const deckTerm = (deck: string) => `deck:"${deck.replace(/([\\"])/g, "\\$1")}"`;

export function rich(template: string, node: React.ReactNode) {
  const i = template.indexOf("\0");
  if (i < 0) return template;
  return <>{template.slice(0, i)}{node}{template.slice(i + 1)}</>;
}

export const packName = (deck: string) => `${deck.replace(/::/g, " - ").replace(/[/\\?%*:|"<>]/g, "")}.pack.json`;

export function relativeShort(iso: string) {
  const ms = new Date(iso).getTime() - Date.now();
  const m = Math.round(ms / 60000);
  if (m < 60) return tr("decks.detail.inMinutes", { n: fmtNumber(Math.max(1, m)) });
  const h = Math.round(m / 60);
  if (h < 24) return tr("decks.detail.inHours", { n: fmtNumber(h) });
  return tr("decks.detail.inDays", { n: fmtNumber(Math.round(h / 24)) });
}

export function Countdown({ deadline, margin }: { deadline: string; margin: number }) {
  const { t, fmtNumber: fn } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  useVisibleInterval(() => setNow(Date.now()), 30_000);
  const ms = new Date(deadline).getTime() - now;
  const d = Math.floor(ms / 86400_000);
  const h = Math.floor((ms % 86400_000) / 3600_000);
  const m = Math.floor((ms % 3600_000) / 60_000);
  const left =
    d > 0
      ? t("decks.detail.countdownDaysHours", { days: fn(d), hours: fn(h) })
      : h > 0
        ? t("decks.detail.countdownHoursMinutes", { hours: fn(h), minutes: fn(m) })
        : t("decks.detail.countdownMinutes", { minutes: fn(m) });
  const untilParts = t("decks.detail.untilDeadline", { left: "\0", date: "\x01" }).split("\0");
  const afterLeft = (untilParts[1] ?? "").split("\x01");
  return (
    <div className="mt-6 flex items-center gap-3 rounded-[20px] border border-highlight/25 bg-highlight/[0.06] px-4 py-3.5">
      <CalendarClock className="size-5 shrink-0 text-highlight" />
      <div className="min-w-0 flex-1 text-sm">
        <span className="text-muted-foreground">
          {untilParts[0]}
          <span className="tabular font-medium text-highlight">{left}</span>
          {afterLeft[0]}
          <span className="whitespace-nowrap">{formatDeadline(deadline)}</span>
          {afterLeft[1] ?? ""}
        </span>
        <div className="text-xs text-muted-foreground">{t("decks.detail.examModeNote", { hours: fn(margin) })}</div>
      </div>
    </div>
  );
}

/** Adaptive decks: per-skill levels, today's pace, and a placement offer before anything is learned. */
export function AdaptiveSummary({ deck, hasNew }: { deck: string; hasNew: boolean }) {
  const { t, fmtNumber: fn, fmtPercent } = useI18n();
  const [summary, setSummary] = useState<LearnerSummary | null>(null);
  useEffect(() => {
    api.skills(deck).then(setSummary, () => setSummary(null));
  }, [deck]);
  if (!summary?.adaptive) return null;
  const answered = summary.skills.some((s) => s.answers > 0);
  const placed = summary.skills.some((s) => s.placement);
  const pct = (x: number | null) => (x == null ? "–" : fmtPercent(x, { maximumFractionDigits: 0 }));
  return (
    <div className="mt-5 flex flex-col gap-3">
      {!answered && !placed && hasNew && (
        <Section>
          <Block
            title={t("decks.detail.placementOfferTitle")}
            description={t("decks.detail.placementOfferBody")}
            aside={<Button size="sm" onClick={() => navigate(`/study?${new URLSearchParams({ deck, placement: String(Date.now()) })}`)}>{t("decks.detail.findMyLevel")}</Button>}
            stackAside
          />
        </Section>
      )}
      {(answered || placed) && (
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
          {summary.skills.map((s) => (
            <span key={s.skill} title={s.answers ? t("decks.detail.skillTooltip", { count: s.answers, n: fn(s.answers), pct: pct(s.success) }) : undefined}>
              <span className="text-foreground">{s.skill}</span> {s.level ? t("decks.detail.skillLevelStable", { level: s.level.tag.split("::").pop() ?? s.level.tag, pct: pct(s.level.progress) }) : pct(s.success)}
            </span>
          ))}
          {summary.known.items > 0 && (
            <span title={summary.known.assumed ? t("decks.detail.knownAssumedTooltip", { n: fn(summary.known.assumed) }) : undefined}>
              {rich(t("decks.detail.knownCount", { n: "\0" }), <span className="text-foreground">{fn(summary.known.items)}</span>)}
            </span>
          )}
          {summary.pace && (
            <span title={summary.pace.reason}>
              {rich(t("decks.detail.newTodayCount", { n: "\0" }), <span className="text-foreground">{fn(summary.pace.value)}</span>)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
