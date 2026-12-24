import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { fmtDay, parseDay } from "@/components/stats-charts";
import type { DeckNode, Stats } from "@/lib/api";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { fmtDate, fmtFixed, useI18n } from "@/lib/i18n";
import { haptic } from "@/lib/haptics";
import { PhoneTitle } from "@/components/phone-shell";
import { PhoneDecksTabs } from "@/components/phone-decks";
import { PhonePickSheet } from "@/components/phone-decks-sheets";
import { type D, type PhoneStatsRange, num, pct, weakDecks } from "./model";
import { DecksSection, ForecastSection, WeakSection } from "./sections";
import { Concepts, Skills } from "./learning";
import { ActivityStats } from "./activity";

const PHONE_STATS_RANGES: [PhoneStatsRange, string][] = [
  ["7d", "stats.phone.range.7d"],
  ["30d", "stats.phone.range.30d"],
  ["1y", "stats.phone.range.1y"],
  ["all", "stats.phone.range.all"],
];
/** Cards answered in a day, as a share of the busiest day: none, then five steps. */
const HEAT_STEPS = 5;

export function Header({
  deck,
  decks,
  hideScope,
  phoneRange,
  onPhoneRangeChange,
}: {
  deck?: string;
  decks: DeckNode[];
  hideScope: boolean;
  phoneRange: PhoneStatsRange;
  onPhoneRangeChange(range: PhoneStatsRange): void;
}) {
  const { t } = useI18n();
  const [sheetOpen, setSheetOpen] = useState(false);
  const scope = (v: string) => navigate(v === "__all" ? "/stats" : `/stats?deck=${encodeURIComponent(v)}`, { replace: true });
  const live = decks.filter((d) => !d.archived);
  const label = deck ? (deck.split("::").pop() || deck) : t("stats.scope.allDecks");

  return (
    <div className="mb-1">
      <PhoneTitle
        title={t("stats.title")}
        className="lib-phone-title px-0 pb-2"
      />
      <PhoneDecksTabs active="stats" />
      {!hideScope && (
        <div className="pdr-stats-bar">
          <button
            type="button"
            aria-label={t("stats.scope.aria")}
            aria-expanded={sheetOpen}
            onClick={() => {
              haptic("light");
              setSheetOpen(true);
            }}
            className="pdr-stats-scope"
          >
            <span className="min-w-0 truncate">{label}</span>
            <ChevronDown className="size-[15px]" strokeWidth={2.2} />
          </button>
          <div className="pdr-stats-range" role="group" aria-label={t("stats.activity.rangeAria")}>
            {PHONE_STATS_RANGES.map(([id, key]) => (
              <button
                key={id}
                type="button"
                aria-pressed={phoneRange === id}
                onClick={() => {
                  haptic("selection");
                  onPhoneRangeChange(id);
                }}
              >
                {t(key)}
              </button>
            ))}
          </div>
        </div>
      )}
      <PhonePickSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={t("stats.scope.aria")}
        value={deck ?? "__all"}
        onPick={scope}
        searchLabel={t("home.header.search")}
        options={[
          { value: "__all", label: t("stats.scope.allDecks") },
          ...live.map((d) => ({ value: d.name, label: d.name.split("::").pop() || d.name, depth: d.depth })),
          ...(deck && !live.some((d) => d.name === deck) ? [{ value: deck, label: deck.split("::").pop() || deck }] : []),
        ]}
      />
    </div>
  );
}

/** Stands in for the phone page at its real size: figures, heatmap, bars. */
export function PhoneLoading() {
  const { t } = useI18n();
  const line = "m-shimmer rounded-[var(--et-r-micro)]";
  return (
    <div className="pdr-loading" role="status" aria-label={t("decks.common.loading")}>
      <div className="pdr-stats-bar">
        <span className={cn(line, "h-4 w-20")} />
        <span className={cn(line, "h-4 w-32")} />
      </div>
      <div className="pdr-stats-figures">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex flex-col items-center gap-2 py-0.5">
            <span className={cn(line, "h-6 w-14")} />
            <span className={cn(line, "h-3 w-16")} />
          </div>
        ))}
      </div>
      <div className={cn(line, "mt-6 h-4 w-20")} />
      <div className={cn(line, "mt-3 h-[138px] w-full")} />
      <div className={cn(line, "mt-8 h-4 w-28")} />
      <div className="mt-3 flex h-[92px] items-end gap-1.5 border-b border-[var(--phone-rule)]">
        {[46, 68, 30, 82, 58, 40, 74, 52, 90, 36, 62, 78].map((h, i) => <span key={i} className="m-shimmer flex-1" style={{ height: `${h}%` }} />)}
      </div>
      <div className={cn(line, "mt-8 h-4 w-28")} />
      <div className="m-shimmer mt-3 h-[7px] w-full rounded-full" />
    </div>
  );
}

interface PhoneBarBucket {
  key: string;
  label: string;
  count: number;
}

function buildPhoneBars(s: Stats, d: D, phoneRange: PhoneStatsRange): {
  bars: PhoneBarBucket[];
  avgPerDay: number;
  avgBarRatio: number;
  ticks: string[];
  density: "wide" | "normal" | "dense";
} {
  const todayDate = parseDay(s.today.day);
  if (phoneRange === "7d") {
    const bars: PhoneBarBucket[] = Array.from({ length: 7 }, (_, i) => {
      const key = d.back(6 - i);
      const row = d.byDay.get(key);
      return { key, label: fmtDay(key, { month: "short", day: "numeric" }), count: row ? d.act(row) : 0 };
    });
    const total = bars.reduce((a, b) => a + b.count, 0);
    const avg = total / 7;
    const max = Math.max(1, ...bars.map((b) => b.count)) * 1.1;
    return {
      bars,
      avgPerDay: avg,
      avgBarRatio: Math.min(98, (avg / max) * 100),
      ticks: [bars[0].label, fmtDay(bars[2].key, { day: "numeric" }), fmtDay(bars[4].key, { day: "numeric" }), bars[6].label],
      density: "wide",
    };
  }
  if (phoneRange === "30d") {
    const bars: PhoneBarBucket[] = Array.from({ length: 30 }, (_, i) => {
      const key = d.back(29 - i);
      const row = d.byDay.get(key);
      return { key, label: fmtDay(key, { month: "short", day: "numeric" }), count: row ? d.act(row) : 0 };
    });
    const total = bars.reduce((a, b) => a + b.count, 0);
    const avg = total / 30;
    const max = Math.max(1, ...bars.map((b) => b.count)) * 1.1;
    return {
      bars,
      avgPerDay: avg,
      avgBarRatio: Math.min(98, (avg / max) * 100),
      ticks: [bars[0].label, fmtDay(bars[10].key, { day: "numeric" }), fmtDay(bars[20].key, { day: "numeric" }), bars[29].label],
      density: "dense",
    };
  }
  if (phoneRange === "1y") {
    const months: { ym: string; label: string; count: number }[] = [];
    for (let i = 11; i >= 0; i--) {
      const dt = new Date(todayDate.getFullYear(), todayDate.getMonth() - i, 1);
      const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
      months.push({ ym, label: fmtDate(dt, { month: "short" }), count: 0 });
    }
    const byMonth = new Map(months.map((m) => [m.ym, m]));
    let total = 0;
    for (let i = 0; i < 365; i++) {
      const key = d.back(i);
      const row = d.byDay.get(key);
      if (!row) continue;
      const c = d.act(row);
      total += c;
      const bucket = byMonth.get(key.slice(0, 7));
      if (bucket) bucket.count += c;
    }
    const bars: PhoneBarBucket[] = months.map((m) => ({ key: m.ym, label: m.label, count: m.count }));
    const avgBar = bars.reduce((a, b) => a + b.count, 0) / bars.length;
    const max = Math.max(1, ...bars.map((b) => b.count)) * 1.1;
    return {
      bars,
      avgPerDay: total / 365,
      avgBarRatio: Math.min(98, (avgBar / max) * 100),
      ticks: [bars[0].label, bars[4].label, bars[8].label, bars[11].label],
      density: "normal",
    };
  }
  // "all": bucket from first recorded day (at least 60d span) up to today into 12 equal spans
  const activeDates = s.days.filter((r) => d.act(r) > 0).map((r) => r.day).sort();
  const earliest = activeDates[0] ? parseDay(activeDates[0]) : parseDay(d.back(59));
  const rawSpan = Math.max(1, Math.round((todayDate.getTime() - earliest.getTime()) / 86_400_000) + 1);
  const spanDays = Math.max(12, rawSpan);
  const bucketCount = 12;
  const bucketSize = spanDays / bucketCount;
  const bars: PhoneBarBucket[] = Array.from({ length: bucketCount }, (_, bi) => {
    const startOffset = Math.round((bucketCount - bi) * bucketSize) - 1;
    const endOffset = Math.max(0, Math.round((bucketCount - bi - 1) * bucketSize));
    let count = 0;
    for (let off = endOffset; off <= startOffset; off++) {
      const row = d.byDay.get(d.back(off));
      if (row) count += d.act(row);
    }
    const k = d.back(Math.max(0, startOffset));
    return { key: `${bi}-${k}`, label: fmtDay(k, { month: "short", day: "numeric" }), count };
  });
  const total = s.days.reduce((a, r) => a + d.act(r), 0);
  const avgBar = bars.reduce((a, b) => a + b.count, 0) / bars.length;
  const max = Math.max(1, ...bars.map((b) => b.count)) * 1.1;
  return {
    bars,
    avgPerDay: total / rawSpan,
    avgBarRatio: Math.min(98, (avgBar / max) * 100),
    ticks: [bars[0].label, bars[Math.floor(bucketCount / 2)].label, fmtDay(s.today.day, { month: "short", day: "numeric" })],
    density: "normal",
  };
}

export function PhoneStatsBody({ stats: s, d, deck, phoneRange }: { stats: Stats; d: D; deck?: string; phoneRange: PhoneStatsRange }) {
  const { t } = useI18n();
  const studied = s.cards.total - s.cards.new;

  // Compute genuine range-scoped KPIs (Reviewed & Retention)
  const { reviewedInWindow, retentionRate } = useMemo(() => {
    let reviewed = 0;
    let rated = 0;
    let again = 0;
    if (phoneRange === "all") {
      for (const row of s.days) {
        reviewed += d.act(row);
        rated += row.reviews;
        again += row.again;
      }
      if (!d.byDay.has(s.today.day)) {
        reviewed += d.act(s.today);
        rated += s.today.reviews;
        again += s.today.again;
      }
    } else {
      const daysBack = phoneRange === "7d" ? 7 : phoneRange === "30d" ? 30 : 365;
      for (let i = 0; i < daysBack; i++) {
        const key = d.back(i);
        const row = d.byDay.get(key) ?? (i === 0 ? s.today : undefined);
        if (!row) continue;
        reviewed += d.act(row);
        rated += row.reviews;
        again += row.again;
      }
    }
    let rate: number | null = null;
    if (phoneRange === "30d" && s.trueRetention.reviewed > 0 && s.trueRetention.rate != null) {
      rate = s.trueRetention.rate;
    } else if (rated > 0) {
      rate = Math.max(0, Math.min(1, (rated - again) / rated));
    } else if (s.trueRetention.reviewed > 0 && s.trueRetention.rate != null) {
      rate = s.trueRetention.rate;
    } else if (s.retention != null) {
      rate = s.retention;
    } else if (studied > 0 && s.recall != null) {
      rate = s.recall;
    }
    return { reviewedInWindow: reviewed, retentionRate: rate };
  }, [s, d, phoneRange, studied]);

  // Module 2: 16x7 monochrome heatmap (112 days ending today)
  const { heatCells, heatMonths } = useMemo(() => {
    const cells = Array.from({ length: 112 }, (_, i) => {
      const key = d.back(111 - i);
      const row = d.byDay.get(key) ?? (i === 111 ? s.today : undefined);
      return { key, count: row ? d.act(row) : 0 };
    });
    const maxCount = Math.max(1, ...cells.map((c) => c.count));
    const leveled = cells.map((c) => ({
      ...c,
      level: c.count <= 0 ? 0 : Math.min(HEAT_STEPS, Math.max(1, Math.ceil((c.count / maxCount) * HEAT_STEPS))),
    }));
    const months: { col: number; span: number; label: string }[] = [];
    let lastMonth = -1;
    let lastCol = -99;
    for (let col = 0; col < 16; col++) {
      const dt = parseDay(cells[col * 7].key);
      const m = dt.getMonth();
      if (m !== lastMonth && (months.length === 0 || col - lastCol >= 3)) {
        months.push({ col: col + 1, span: Math.min(3, 16 - col), label: fmtDate(dt, { month: "short" }) });
        lastMonth = m;
        lastCol = col;
      }
    }
    return { heatCells: leveled, heatMonths: months };
  }, [s, d]);

  // Module 3: Daily reviews bars wired to phoneRange
  const chart = useMemo(() => buildPhoneBars(s, d, phoneRange), [s, d, phoneRange]);
  const barMax = Math.max(1, ...chart.bars.map((b) => b.count)) * 1.1;

  // Module 4: Card maturity breakdown
  const young = Math.max(0, s.cards.review - s.cards.mature);
  const maturityTotal = s.cards.total;
  const maturity = [
    { key: "mature", label: t("stats.state.mature"), count: s.cards.mature, color: "var(--foreground)" },
    { key: "young", label: t("stats.state.young"), count: young, color: "color-mix(in oklab, var(--foreground) 46%, var(--background))" },
    { key: "learning", label: t("stats.state.learning"), count: s.cards.learning, color: "var(--learn)" },
    { key: "new", label: t("stats.state.new"), count: s.cards.new, color: "var(--new)" },
  ];

  const weak = useMemo(() => weakDecks(s, d, deck), [s, d, deck]);
  const early = studied > 0 && d.activeDays < 4;

  return (
    <div data-phone-stats-body>
      {/* 1. 3-col KPI band */}
      <div className="pdr-stats-figures">
        <div>
          <strong>{t("stats.phone.streakDays", { n: num(s.streak) })}</strong>
          <span>{t("stats.phone.streak")}</span>
        </div>
        <div>
          <strong>{retentionRate != null ? pct(retentionRate) : "–"}</strong>
          <span>{t("stats.phone.retention")}</span>
        </div>
        <div>
          <strong>{num(reviewedInWindow)}</strong>
          <span>{t("stats.phone.reviewed")}</span>
        </div>
      </div>

      {/* 2. Activity (Last 16 weeks) */}
      <div className="pdr-stats-sec-head">
        <h2>{t("settings.privacy.activity.title")}</h2>
        <span>{t("stats.phone.last16Weeks")}</span>
      </div>
      <div className="pdr-heat-months" aria-hidden="true">
        {heatMonths.map((m) => (
          <span key={`${m.col}-${m.label}`} style={{ gridColumn: `${m.col} / span ${m.span}` }}>{m.label}</span>
        ))}
      </div>
      <div className="pdr-heat" role="img" aria-label={t("stats.phone.heatmapAria")}>
        {heatCells.map((cell) => (
          <i key={cell.key} data-l={cell.level} title={`${fmtDay(cell.key, { month: "short", day: "numeric" })} · ${num(cell.count)}`} />
        ))}
      </div>

      {/* 3. Daily reviews */}
      <div className="pdr-stats-sec-head">
        <h2>{t("stats.phone.dailyReviews")}</h2>
        <span>{t("stats.phone.averagePerDay", { n: chart.avgPerDay > 0 && chart.avgPerDay < 10 ? fmtFixed(chart.avgPerDay, 1) : num(chart.avgPerDay) })}</span>
      </div>
      <div className="pdr-daily-bars-wrap">
        <div
          className="pdr-daily-bars"
          data-density={chart.density}
          style={{ "--avg": `${chart.avgBarRatio}%` } as React.CSSProperties}
          role="img"
          aria-label={t("stats.time.chartAria")}
        >
          {chart.bars.map((item, i) => (
            <i
              key={item.key}
              title={`${item.label} · ${num(item.count)}`}
              className={cn("pdr-daily-bar", i === chart.bars.length - 1 && "is-latest", item.count === 0 && "is-empty")}
              style={{ height: `${Math.max(3, (item.count / barMax) * 100)}%` }}
            />
          ))}
        </div>
        <div className="pdr-daily-ticks">
          {chart.ticks.map((tick, i) => (
            <span key={`${i}-${tick}`}>{tick}</span>
          ))}
        </div>
      </div>

      {/* 4. Card maturity */}
      <div className="pdr-stats-sec-head">
        <h2>{t("stats.phone.cardMaturity")}</h2>
        {maturityTotal > 0 && <span>{t("decks.common.cardsCount", { count: maturityTotal, n: num(maturityTotal) })}</span>}
      </div>
      <div className="pdr-maturity-bar" role="img" aria-label={t("stats.library.chartAria")}>
        {maturity.map((seg) =>
          seg.count > 0 ? <i key={seg.key} style={{ flex: seg.count, background: seg.color }} /> : null,
        )}
      </div>
      <div className="pdr-maturity-legend">
        {maturity.map((seg) => {
          const ratio = maturityTotal > 0 ? seg.count / maturityTotal : 0;
          const shareLabel = seg.count > 0 && ratio < 0.005 ? "<1%" : pct(Math.round(ratio * 100) / 100);
          return (
            <span key={seg.key} className="pdr-maturity-legend-item">
              <i style={{ background: seg.color }} aria-hidden="true" />
              <span>{seg.label}</span>
              <b>{shareLabel}</b>
            </span>
          );
        })}
      </div>

      {/* Deeper details tucked quietly below Card maturity */}
      <details className="pdr-stats-more">
        <summary>
          <span>{t("editor.item.tabMemory")} &amp; {t("stats.forecast.question")}</span>
          <ChevronDown className="size-4" />
        </summary>
        <div className="pdr-stats-more-body">
          {deck && <Skills deck={deck} />}
          {deck && <Concepts deck={deck} />}
          <ForecastSection stats={s} d={d} deck={deck} />
          <WeakSection stats={s} d={d} deck={deck} weak={weak} early={early} />
          {!deck && <DecksSection stats={s} d={d} />}
          {!deck && <div data-activity-stats><ActivityStats /></div>}
        </div>
      </details>
    </div>
  );
}
