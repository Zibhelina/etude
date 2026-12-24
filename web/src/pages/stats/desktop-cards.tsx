import { useId, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { studyRemainingCounts } from "@/lib/study-counts";
import { ChevronRight, Timer } from "lucide-react";
import { ChartTip, dayKey, fmtDay, fmtDuration, hourName, parseDay, type Part } from "@/components/stats-charts";
import { crossing } from "@/components/stats-viz";
import type { DeckNode, StatsScheduler, Stats } from "@/lib/api";
import { navigate } from "@/lib/router";
import { HomeMark } from "@/components/home-primitives";
import { daysWords } from "@/components/item-memory";
import { cn } from "@/lib/utils";
import { fmtDate, fmtFixed, t, useI18n } from "@/lib/i18n";
import { type Answers, type D, type RangeKey, type StatsTab, YEAR, answersOf, deckScopeQuery, derive, num, pct, rollUp, shortName, spanOf, statesParts, studyUrl, weakDecks, weeksOf } from "./model";
import { Foot, Section, rich } from "./layout";
import { DayBars, StrengthSection, WeakTags, habitSentence, stopSentence } from "./sections";
import { Concepts, Schedulers, Skills } from "./learning";
import { PracticePanel } from "./practice";
import { ActivityStats } from "./activity";
import { Axis, type Bar, Cover, DeskLoading, Orb, Panel, Pills, Plot, Split, Track, copyless, shortDay, useCopy, useRangeStats, useTip } from "./desktop-ui";

export function DeskBody({ base, deck, decks, range, onError }: { base: Stats; deck?: string; decks: DeckNode[]; range: RangeKey; onError(message: string): void }) {
  const read = useRangeStats(base, deck, range, onError);
  const d = useMemo(() => derive(base), [base]);
  const kind = base.scheduler ? (base.schedulers.find((x) => x.id === base.scheduler)?.kind ?? (base.scheduler === "fsrs" ? "fsrs" : "drill")) : "fsrs";
  if (!read) return <DeskLoading />;
  const shown = { s: read.stats, range: read.range };
  return (
    <>
      <Figures {...shown} base={base} kind={kind} />
      <YearActivity {...shown} base={base} d={d} />
      {kind === "drill" ? (
        <>
          <div className="sd-pair">
            <DailyCard {...shown} base={base} drill />
            <Panel title={copyless("stats.drill.whenQuestion")}><HourPlot s={read.stats} tall /></Panel>
          </div>
          {base.practice.length > 0 && (
            <div className="sd-more sd-flow">
              {base.practice.map((p) => <PracticePanel key={p.cardId} card={p} />)}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="sd-pair">
            <DailyCard {...shown} base={base} />
            {kind === "fsrs" ? <CurveCard s={base} d={d} /> : <GroupsCard summary={base.schedulers[0]} />}
          </div>
          <div className="sd-pair">
            <MixCard {...shown} base={base} deck={deck} kind={kind} />
            <RhythmCard s={read.stats} base={base} d={d} deck={deck} decks={decks} kind={kind} />
          </div>
          {kind === "fsrs" && <DeckMastery s={base} d={d} deck={deck} decks={decks} />}
          {kind === "fsrs" && <Deeper s={base} d={d} deck={deck} />}
        </>
      )}
    </>
  );
}

const perAnswer = (ms: number) => (ms < 60_000 ? `${fmtFixed(ms / 1000, 1)}s` : fmtDuration(ms));

/** Four open figures between hairlines. */
function Figures({ s, base, range, kind }: { s: Stats; base: Stats; range: RangeKey; kind: "fsrs" | "rated" | "drill" }) {
  const { t, copy, rangeName } = useCopy();
  const total = s.days.reduce((a, x) => a + answersOf(x), 0);
  const ms = s.days.reduce((a, x) => a + x.ms, 0);
  const best = Math.max(base.bestStreak, s.bestStreak, base.streak);
  const average = total / spanOf(s, range);
  const target = pct(base.desiredRetention);
  const days = (n: number) => copy(`${num(n)}d`, t("stats.count.days", { count: n, n: num(n) }));
  const figures: [string, string][] = [
    [num(total), `${kind === "drill" ? copy("Runs", t("stats.drill.runs")) : copy("Reviewed", t("editor.memory.factReviews"))} · ${rangeName(range)}`],
    kind === "drill" ? [total ? perAnswer(ms / total) : "—", t("stats.drill.perRun")]
      : kind === "rated" ? [pct(s.schedulers[0]?.passRate, 1), copy("Pass rate", t("stats.verdict.correct"))]
        : [pct(s.retention, 1), copy(`True retention · Target ${target}`, `${t("editor.browse.col.recall")} · ${t("stats.chart.target")} ${target}`)],
    [average > 0 && average < 10 ? fmtFixed(average, 1) : num(average), copy(`Daily average${ms && total && kind !== "drill" ? ` · ${perAnswer(ms / total)} / card` : ""}`, t("decks.options.label.reviewsPerDay"))],
    [days(base.streak), copy(`Streak · Best ${num(best)}d`, `${t("stats.habits.dayStreak")} · ${t("stats.habits.bestStreak", { n: num(best) })}`)],
  ];
  return (
    <section className="sd-figures" aria-label={t("stats.title")}>
      {figures.map(([value, caption]) => <div key={caption}><strong>{value}</strong><span>{caption}</span></div>)}
    </section>
  );
}

/** 52 weeks, Monday first, as square cells; each row ends in that weekday's average. */
function YearActivity({ s, base, d, range }: { s: Stats; base: Stats; d: D; range: RangeKey }) {
  const { t, copy, rangeName } = useCopy();
  const tip = useTip();
  const { cells, months, averages, share } = useMemo(() => {
    const end = parseDay(base.today.day);
    const elapsed = 51 * 7 + ((end.getDay() + 6) % 7);
    const counts = new Map(base.days.map((x) => [x.day, x]));
    const active = base.days.map(answersOf).filter((n) => n > 0).sort((a, b) => a - b);
    // One marathon day shouldn't wash out the rest of the year.
    const ceiling = Math.max(1, active[Math.floor((active.length - 1) * 0.94)] ?? 1);
    const cells = Array.from({ length: 364 }, (_, i) => {
      const date = new Date(end);
      date.setDate(date.getDate() - elapsed + i);
      const day = dayKey(date), entry = i <= elapsed ? counts.get(day) : undefined, n = answersOf(entry);
      return { day, date, entry, n, level: i > elapsed ? null : n ? Math.min(5, Math.ceil((n / ceiling) * 5)) : 0 };
    });
    const months = cells.flatMap((c, i) => (c.date.getDate() === 1 && i < 357 ? [{ column: Math.floor(i / 7) + 1, label: fmtDate(c.date, { month: "short" }) }] : []));
    const averages = Array.from({ length: 7 }, (_, row) => {
      const days = cells.filter((c, i) => i % 7 === row && c.level != null);
      return days.reduce((a, c) => a + c.n, 0) / Math.max(1, days.length);
    });
    const past = cells.filter((c) => c.level != null);
    return { cells, months, averages, share: past.filter((c) => c.n > 0).length / past.length };
  }, [base]);
  const top = Math.max(0.01, ...averages);
  const weekday = (i: number) => fmtDate(new Date(2024, 0, 1 + i), { weekday: "short" });
  const busiest = s.days.reduce<Stats["days"][number] | null>((a, x) => (answersOf(x) > answersOf(a ?? undefined) ? x : a), null);
  const count = (x: Answers) => [x.reviews ? t("stats.count.answers", { count: x.reviews, n: num(x.reviews) }) : "", x.runs ? t("stats.count.runs", { count: x.runs, n: num(x.runs) }) : ""].filter(Boolean).join(" · ");
  const total = base.days.reduce((a, x) => a + answersOf(x), 0);
  const activeDays = cells.filter((c) => c.n > 0).length;
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const el = e.target as HTMLElement, i = Number(el.dataset.i ?? -1), c = cells[i];
    if (!c || c.level == null) return tip.hide();
    if (i !== tip.at) tip.show(el, i, [fmtDay(c.day), c.entry && c.n ? `${count(c.entry)}${c.entry.ms ? ` · ${fmtDuration(c.entry.ms)}` : ""}` : t("stats.heatmap.noStudy")]);
  };
  return (
    <section className="sd-band" aria-label={t("settings.privacy.activity.title")}>
      <div className="sd-title">
        <h2>{t("settings.privacy.activity.title")}</h2>
        <small>{copy("Last 52 weeks", `${num(52)} × ${num(7)}`)}</small>
      </div>
      <p className="sd-answer">{copy(`You studied on ${activeDays > 0 && share < 0.005 ? "<1%" : pct(share)} of days over the last 52 weeks.`, "") || habitSentence(base, d)}</p>
      <div className="sd-year" ref={tip.box}>
        <div className="sd-months" aria-hidden>{months.map((m) => <span key={m.column} style={{ gridColumn: `${m.column} / span 3` }}>{m.label}</span>)}</div>
        <div className="sd-weekdays" aria-hidden>{averages.map((_, i) => <span key={i}>{i % 2 ? "" : weekday(i)}</span>)}</div>
        <div className="sd-heat" role="img" onPointerMove={onMove} onPointerLeave={tip.hide}
          aria-label={t("stats.heatmap.aria", { weeks: num(52), total: num(total), count: activeDays, days: num(activeDays) })}>
          {cells.map((c, i) => <i key={c.day} data-i={i} data-l={c.level ?? "future"} data-today={c.day === base.today.day || undefined} />)}
        </div>
        <div className="sd-week">
          <div className="sd-week-title">{copy("Daily average", t("decks.options.label.reviewsPerDay"))}</div>
          <div className="sd-week-rows" role="list">
            {averages.map((n, i) => {
              const text = top < 10 ? fmtFixed(n, 1) : num(n);
              return <div key={i} role="listitem" title={`${weekday(i)} · ${text}`} aria-label={`${weekday(i)}: ${text}`}><i style={{ "--share": n / top } as CSSProperties} /><span>{text}</span></div>;
            })}
          </div>
        </div>
        <div className="sd-year-foot">
          <span>{busiest && answersOf(busiest) > 0 && `${copy(range === "all" ? "Busiest day" : `Busiest in ${rangeName(range)}`, t("stats.practice.best"))}: ${fmtDay(busiest.day, { month: "short", day: "numeric" })} · ${count(busiest)}`}</span>
          <span className="sd-legend" aria-hidden><span>{t("stats.heatmap.less")}</span>{[1, 2, 3, 4, 5].map((l) => <i key={l} data-l={l} />)}<span>{t("stats.heatmap.more")}</span></span>
        </div>
        {tip.node}
      </div>
    </section>
  );
}

function historyBars(s: Stats, range: RangeKey): Bar[] {
  const tip = (n: number) => (n ? t("stats.count.answers", { count: n, n: num(n) }) : t("stats.heatmap.noStudy"));
  const end = parseDay(s.today.day);
  if (range === "7d" || range === "30d") {
    const byDay = new Map(s.days.map((x) => [x.day, x]));
    const n = range === "7d" ? 7 : 14;
    return Array.from({ length: n }, (_, i) => {
      const date = new Date(end);
      date.setDate(date.getDate() - (n - 1 - i));
      const day = dayKey(date), entry = byDay.get(day), value = answersOf(entry);
      return { key: day, value, tick: shortDay(day), tip: [fmtDay(day), `${tip(value)}${entry?.ms ? ` · ${fmtDuration(entry.ms)}` : ""}`] };
    });
  }
  // Long ranges group by month, so the bars stay readable.
  const totals = new Map<string, number>();
  for (const x of s.days) totals.set(x.day.slice(0, 7), (totals.get(x.day.slice(0, 7)) ?? 0) + answersOf(x));
  const first = parseDay(range === "1y" ? s.window.from : (s.days.find((x) => answersOf(x) > 0)?.day ?? s.today.day));
  const out: Bar[] = [];
  for (const m = new Date(first.getFullYear(), first.getMonth(), 1); m <= end; m.setMonth(m.getMonth() + 1)) {
    const key = dayKey(m).slice(0, 7), value = totals.get(key) ?? 0;
    out.push({ key, value, tick: fmtDate(m, { month: "short" }), tip: [fmtDate(m, { month: "long", year: "numeric" }), tip(value)] });
  }
  return out;
}

/** Reviews done, or due: one card, a pill switches between them. */
function DailyCard({ s, base, range, drill }: { s: Stats; base: Stats; range: RangeKey; drill?: boolean }) {
  const { t, copy } = useCopy();
  const [mode, setMode] = useState<"history" | "forecast">("history");
  const future = mode === "forecast" && !drill;
  const monthly = range === "1y" || range === "all";
  const history = useMemo(() => historyBars(s, range), [s, range]);
  const forecast = base.forecast.slice(0, range === "7d" ? 14 : 30);
  const bars: Bar[] = future ? forecast.map((x, i) => ({
    key: x.day, value: x.due, tick: i ? shortDay(x.day) : t("stats.day.today"),
    tip: [i === 0 ? t("stats.day.today") : i === 1 ? t("stats.day.tomorrow") : fmtDay(x.day), i === 0 && base.overdue
      ? t("stats.forecast.tipDueWithOverdue", { count: x.due, n: num(x.due), overdue: num(base.overdue) })
      : t("stats.forecast.tipDue", { count: x.due, n: num(x.due) })],
  })) : history;
  const n = bars.length, sum = bars.reduce((a, b) => a + b.value, 0);
  const perDay = monthly ? s.days.reduce((a, x) => a + answersOf(x), 0) / spanOf(s, range) : sum / n;
  // Today carries the whole backlog: past half again the next busiest day it is cut, so the days after stay readable.
  const rest = Math.max(1, ...bars.slice(1).map((b) => b.value));
  const cap = future && bars.slice(1).some((b) => b.value) && bars[0].value > rest * 1.5 ? rest * 1.5 : undefined;
  const peak = bars.reduce((a, b, i) => (b.value > bars[a].value ? i : a), 0);
  let mark: { at: number; label: string } | null = null;
  if (future && base.deadline) {
    const at = new Date(base.deadline), i = forecast.findIndex((x) => x.day === dayKey(at));
    if (i >= 0) mark = { at: i + (at.getHours() + at.getMinutes() / 60) / 24, label: `${t("stats.forecast.exam")} · ${shortDay(dayKey(at))}` };
  }
  const place = (i: number) => ((i + 0.5) / n) * 100;
  const step = Math.max(2, Math.ceil(n / 7));
  const marks: [number, string][] = monthly && !future
    ? n < 4 ? bars.map((b, i) => [place(i), b.tick]) : bars.flatMap((b, i): [number, string][] => (i % step === 0 ? [[place(i), n > 24 ? fmtDate(parseDay(`${b.key}-01`), { month: "short", year: "2-digit" }) : b.tick]] : []))
    : [0, 1 / 3, 2 / 3, 1].map((f) => Math.round(f * (n - 1))).map((i) => [i === 0 ? 0 : i === n - 1 ? 100 : place(i), bars[i].tick]);
  const title = future ? copy("Review forecast", t("stats.forecast.question")) : drill ? copy("Daily runs", t("stats.drill.howMuchQuestion")) : copy("Daily reviews", t("editor.memory.factReviews"));
  const average = perDay > 0 && perDay < 10 ? fmtFixed(perDay, 1) : num(perDay);
  return (
    <Panel title={title} aside={!drill && (
      <Pills<"history" | "forecast"> label={title} value={mode} onChange={setMode} options={[["history", t("editor.item.tabHistory")], ["forecast", copy("Forecast", t("stats.forecast.question"))]]} />
    )}>
      <div className="sd-readout">
        <span>{!sum ? future ? t("stats.forecast.emptyAnswer") : t("stats.activity.nothingYet")
          : future ? base.overdue ? t("stats.forecast.footOverdue", { count: base.overdue, n: num(base.overdue) }) : copy(`Busiest: ${bars[peak].tick} · ${num(bars[peak].value)} due`, t("stats.forecast.tipDue", { count: bars[peak].value, n: num(bars[peak].value) }))
            : copy(`Avg ${average} / day`, `${t("decks.options.label.reviewsPerDay")}: ${average}`)}</span>
        <small>{future ? copy(`Next ${n} days`, t("stats.count.days", { count: n, n: num(n) })) : monthly ? copy(range === "1y" ? "Past year, by month" : "All time, by month", "") : copy(`Last ${n} days`, t("stats.count.days", { count: n, n: num(n) }))}</small>
      </div>
      <Plot key={mode} bars={bars} hot={future && sum ? peak : undefined} cap={cap} mark={mark}
        average={future ? undefined : monthly ? perDay * (YEAR / 12) : perDay}
        label={`${title}: ${bars.map((b) => `${b.tick} ${num(b.value)}`).join(", ")}`} />
      <Axis marks={marks} />
    </Panel>
  );
}

/** The middle card's stability, placed inside its histogram bin; null past the last bound. */
function medianStability(bins: Stats["stability"]): number | null | undefined {
  const total = bins.reduce((a, b) => a + b.cards, 0);
  if (!total) return undefined;
  let seen = 0;
  for (let i = 0; i < bins.length; i++) {
    if (seen + bins[i].cards >= total / 2) {
      const hi = bins[i].upTo, lo = i ? bins[i - 1].upTo! : 0.25;
      return hi == null ? null : lo * (hi / lo) ** ((total / 2 - seen) / bins[i].cards);
    }
    seen += bins[i].cards;
  }
  return null;
}

/** Mean predicted recall over the studied cards if reviews stopped today, from the engine's FSRS-6 curve. */
function CurveCard({ s, d }: { s: Stats; d: D }) {
  const { t, copy } = useCopy();
  const fade = useId();
  const box = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const SPAN = 60, target = d.target;
  const points = s.curve.filter((p) => p.days <= SPAN);
  const title = copy("Forgetting curve", t("stats.curve.question"));
  const early = d.activeDays < 4;
  if (points.length < 2 || early) return (
    <Panel title={title} aside="FSRS-6">
      <p className="sd-blank">{points.length < 2 ? t("stats.memory.footNoReviews") : t("stats.curve.early", { date: fmtDay(d.back(-(7 - d.activeDays))) })}</p>
    </Panel>
  );
  const start = points[0].recall, end = points[points.length - 1].recall;
  const top = Math.min(1, Math.max(start, target) + 0.015), floor = Math.max(0, Math.min(end, target) - 0.06);
  const x = (day: number) => (day / SPAN) * 100, y = (r: number) => 6 + ((top - r) / (top - floor)) * 94;
  const line = points.map((p, i) => {
    const next = points[i + 1], at = `${x(p.days) * 6} ${y(p.recall) * 2}`;
    if (!i || !next) return `${i ? "L" : "M"}${at}`;
    return `Q${at} ${x((p.days + next.days) / 2) * 6} ${y((p.recall + next.recall) / 2) * 2}`;
  }).join("");
  const cross = crossing(s.curve, target);
  const dot = cross && cross <= SPAN ? cross : null;
  const median = medianStability(s.stability);
  const hot = hover == null ? null : points[hover];
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), day = ((e.clientX - r.left) / r.width) * SPAN;
    setHover(points.reduce((a, p, i) => (Math.abs(p.days - day) < Math.abs(points[a].days - day) ? i : a), 0));
  };
  const height = box.current?.clientHeight ?? 176, width = box.current?.clientWidth ?? 300;
  return (
    <Panel title={title} aside={(
      <span className="sd-badges">
        <span>{copy("Target", t("stats.chart.target"))} <b>{pct(target)}</b></span>
        {median !== undefined && <span title={t("stats.strength.chartAria")}>{copy("Median stability", t("stats.strength.chartAria"))} <b>{median === null ? t("stats.strength.bin.over6mo") : `≈ ${daysWords(median)}`}</b></span>}
      </span>
    )}>
      <div className="sd-readout"><span>{stopSentence(s, target)}</span></div>
      <div className="sd-plot sd-curve" ref={box} role="img" onPointerMove={onMove} onPointerLeave={() => setHover(null)}
        aria-label={t("stats.curve.aria", { from: Math.round(start * 100), to: Math.round(end * 100), count: SPAN, days: num(SPAN) })}>
        <svg viewBox="0 0 600 200" preserveAspectRatio="none" aria-hidden>
          <defs><linearGradient id={fade} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity=".17" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
          <path d={`${line}L600 200L0 200Z`} fill={`url(#${fade})`} />
          <path className="sd-line" d={line} />
        </svg>
        <div className="sd-target" data-under={end > target || undefined} style={{ top: `${y(target)}%` }}><span>{pct(target)} {t("stats.chart.target")}</span></div>
        {dot && <div className="sd-drop" style={{ left: `${x(dot)}%`, top: `${y(target)}%` }} />}
        {dot && <div className={cn("sd-dot", x(dot) > 47 && "is-flipped")} style={{ left: `${x(dot)}%`, top: `${y(target)}%` }}><span><b>{daysWords(dot)}</b></span></div>}
        <div className="sd-start" style={{ top: `${y(start)}%` }} data-below={y(start) > y(target) || undefined}>{pct(start)}</div>
        <div className="sd-end" style={{ top: `${y(end)}%` }} data-below={(end <= target && y(end) - y(target) < 26) || undefined}>{pct(end)}</div>
        {hot && <div className="sd-cursor" style={{ left: `${x(hot.days)}%` }} />}
        {hot && <div className="sd-dot" style={{ left: `${x(hot.days)}%`, top: `${y(hot.recall)}%` }} />}
        <ChartTip width={width} tip={hot && { x: (x(hot.days) / 100) * width, y: (y(hot.recall) / 100) * height, lines: [hot.days ? t("stats.curve.inDays", { count: hot.days, n: num(hot.days) }) : t("stats.curve.now"), t("stats.curve.avgRecall", { pct: pct(hot.recall, 1) })] }} />
      </div>
      <Axis marks={[[0, t("stats.day.today")], [25, num(15)], [50, num(30)], [75, num(45)], [100, t("stats.count.days", { count: SPAN, n: num(SPAN) })]]} />
    </Panel>
  );
}

const MATURITY_INK: Record<string, string> = { mature: "var(--sd-ink)", young: "color-mix(in oklab, var(--sd-ink) 52%, var(--sd-matte))", learning: "var(--learn)", new: "var(--new)" };
const ratingParts = (r: Stats["ratings"]): Part[] => (["again", "hard", "good", "easy"] as const).map((key) => ({ key, label: t(`stats.rating.${key}`), value: r[key], color: `var(--${key})` }));

/** What the cards are made of, and how they were answered. */
function MixCard({ s, base, range, deck, kind }: { s: Stats; base: Stats; range: RangeKey; deck?: string; kind: "fsrs" | "rated" }) {
  const { t, copy, rangeName } = useCopy();
  const scope = deckScopeQuery(deck), c = base.cards;
  const states = statesParts({ new: c.new, learning: c.learning, young: c.review - c.mature, mature: c.mature }, (q) => navigate(`/browse?q=${encodeURIComponent(scope + q)}`))
    .map((p) => ({ ...p, color: MATURITY_INK[p.key] })).reverse();
  const order = ["mature", "young", "learning", "new"];
  states.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  const ratings = ratingParts(s.ratings), ratingsTitle = copy("Answer ratings", t("stats.answers.ratingsAria"));
  const v = s.verdicts, verdicts: Part[] = [
    { key: "correct", label: t("stats.verdict.correct"), value: v.correct, color: "var(--good)" },
    { key: "partial", label: t("stats.verdict.partial"), value: v.partial, color: "var(--hard)" },
    { key: "incorrect", label: t("stats.verdict.incorrect"), value: v.incorrect, color: "var(--again)" },
    { key: "ungraded", label: t("stats.verdict.ungraded"), value: v.ungraded, color: "var(--muted-foreground)" },
  ];
  const graded = verdicts.some((p) => p.value > 0);
  if (kind === "rated") return (
    <Panel title={ratingsTitle} aside={rangeName(range)}>
      <Split row parts={ratings} label={ratingsTitle} />
      {graded && <><hr /><div className="sd-title"><h3>{t("stats.answers.gradedHeading")}</h3></div><Split row parts={verdicts} label={t("stats.answers.verdictsAria")} /></>}
    </Panel>
  );
  return (
    <Panel title={copy("Card maturity", t("stats.library.chartAria"))} aside={copy(`${num(c.total)} active cards`, t("stats.count.cards", { count: c.total, n: num(c.total) }))}>
      <Split parts={states} label={t("stats.library.chartAria")} />
      <hr />
      <div className="sd-title"><h3>{ratingsTitle}</h3><small>{rangeName(range)}</small></div>
      <Split row parts={ratings} label={ratingsTitle} />
      {graded && <><hr /><div className="sd-title"><h3>{t("stats.answers.gradedHeading")}</h3></div><Split row parts={verdicts} label={t("stats.answers.verdictsAria")} /></>}
    </Panel>
  );
}

function HourPlot({ s, tall, sharpest }: { s: Stats; tall?: boolean; sharpest?: number }) {
  const total = s.hours.reduce((a, h) => a + h.reviews, 0);
  const peak = s.hours.reduce((a, h) => (h.reviews > s.hours[a].reviews ? h.hour : a), 0);
  const bars = s.hours.map((h): Bar => {
    const share = total ? Math.round((h.reviews / total) * 100) : 0;
    return {
      key: String(h.hour), value: h.reviews, tick: hourName(h.hour),
      tip: [hourName(h.hour), !h.reviews ? t("stats.hours.tipNothing") : h.rated ? t("stats.hours.tipWithRated", { share, notAgain: Math.round((h.passed / h.rated) * 100) }) : t("stats.hours.tipShare", { share })],
    };
  });
  return (
    <>
      <Plot low={!tall} bars={bars} hot={sharpest ?? (total ? peak : undefined)} label={`${t("stats.hours.chartAria")}: ${bars.filter((b) => b.value).map((b) => `${b.tick} ${num(b.value)}`).join(", ")}`} />
      <Axis marks={[[0, hourName(0)], [25, hourName(6)], [50, hourName(12)], [75, hourName(18)], [100, hourName(23)]]} />
    </>
  );
}

/** When you study, then where it's slipping: the weakest decks, or tags when the scope is a single deck. */
function RhythmCard({ s, base, d, deck, decks, kind }: { s: Stats; base: Stats; d: D; deck?: string; decks: DeckNode[]; kind: "fsrs" | "rated" }) {
  const { t, copy } = useCopy();
  const { sharpest, busiest, hourTotal } = useMemo(() => derive(s), [s]);
  const aside = sharpest ? copy(`Sharpest at ${hourName(sharpest.hour)} · ${pct(sharpest.passed / sharpest.rated)} recall`, `${hourName(sharpest.hour)} · ${pct(sharpest.passed / sharpest.rated)}`)
    : hourTotal ? copy(`Mostly at ${hourName(busiest.hour)}`, hourName(busiest.hour)) : "";
  const early = d.activeDays < 4;
  const weak = weakDecks(base, d, deck).slice(0, 3).map((r) => ({
    key: r.deck, name: shortName(r.deck), recall: r.recall!, deck: r.deck as string | null,
    open: () => navigate(`/stats?deck=${encodeURIComponent(r.deck)}`), study: () => navigate(studyUrl(r.deck, r.due ? "" : "&ahead=1")),
  }));
  const tags = weak.length ? [] : base.tagTree.filter((x) => x.direct && x.seen > 0).sort((a, b) => a.recall! - b.recall! || b.seen - a.seen).slice(0, 3).map((x) => ({
    key: x.tag, name: `#${x.tag.split("::").pop()}`, recall: x.recall!, deck: null,
    open: () => navigate(`/browse?q=${encodeURIComponent(`${deckScopeQuery(deck)}tag:${x.tag}`)}`), study: null,
  }));
  const rows = weak.length ? weak : tags;
  return (
    <Panel title={copy("Study rhythm", t("stats.hours.question"))} aside={aside}>
      <HourPlot s={s} tall={kind === "rated"} sharpest={sharpest?.hour} />
      {kind === "fsrs" && (
        <>
          <hr />
          <div className="sd-title"><h3>{early || !rows.length || rows.some((r) => r.recall < d.target) ? t("sync.state.needsAttention") : copy("Lowest recall", t("stats.weak.question"))}</h3><small>{t("editor.browse.col.recall")}</small></div>
          {early || !rows.length ? <p className="sd-note">{t("stats.weak.tooEarly")}</p> : (
            <div className="sd-weak">
              {rows.map((r) => (
                <div key={r.key}>
                  <button type="button" className="sd-open" onClick={r.open}>{r.deck && <Cover deck={r.deck} decks={decks} size={24} />}<b>{r.name}</b></button>
                  <Track value={r.recall} label={t("stats.chart.targetBarAria", { recall: Math.round(r.recall * 100), target: Math.round(d.target * 100) })} />
                  <span>{pct(r.recall)}</span>
                  {r.study && <Orb label={`${t("stats.action.practice")} · ${r.name}`} onClick={r.study} />}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Panel>
  );
}

/** Leitner boxes and the like: where a rated script has put the cards. */
function GroupsCard({ summary }: { summary: StatsScheduler }) {
  const { t } = useI18n();
  const g = summary.groups;
  if (!g) return <Panel title={summary.name}><p className="sd-blank">{t("stats.rated.foot", { name: summary.name })}</p></Panel>;
  const seen = g.bins.reduce((a, b) => a + b.cards, 0) + g.other;
  return (
    <Panel title={t("stats.rated.groupsQuestion", { group: g.label.toLowerCase() })} aside={summary.name}>
      <div className="sd-readout"><span>{seen ? rich(t("stats.rated.groupsAnswer", { count: seen, n: num(seen) })) : t("stats.rated.groupsEmpty", { group: g.label.toLowerCase() })}</span></div>
      <Plot label={t("stats.rated.groupsChartAria", { group: g.label })} bars={g.bins.map((b) => ({ key: b.key, value: b.cards, tick: b.key, tip: [t("stats.rated.groupsBarTip", { group: g.label, bin: b.key, count: b.cards, n: num(b.cards) })] }))} />
      <Axis marks={g.bins.map((b, i) => [((i + 0.5) / g.bins.length) * 100, b.key])} />
      {g.other > 0 && <p className="sd-note">{t("stats.rated.groupsOther", { count: g.other, n: num(g.other), group: g.label.toLowerCase() })}</p>}
    </Panel>
  );
}

/** Every deck in scope as an open tree: its share of mature cards, what's waiting, and a way in. */
function DeckMastery({ s, d, deck, decks }: { s: Stats; d: D; deck?: string; decks: DeckNode[] }) {
  const { t, copy } = useCopy();
  const live = useMemo(() => decks.filter((x) => !x.archived && x.cards > 0 && (!deck || x.name === deck || x.name.startsWith(deck + "::"))), [decks, deck]);
  const root = deck ? deck.split("::").length - 1 : 0;
  const kidCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { name } of live) {
      const cut = name.lastIndexOf("::");
      if (cut >= 0) counts.set(name.slice(0, cut), (counts.get(name.slice(0, cut)) ?? 0) + 1);
    }
    return counts;
  }, [live]);
  const tops = live.filter((x) => x.depth === root);
  const [open, setOpen] = useState<Set<string>>(() => new Set(tops.length === 1 ? [tops[0].name] : []));
  if (!live.length) return null;
  const shown = live.filter((x) => {
    const parts = x.name.split("::");
    for (let i = root + 1; i < parts.length; i++) if (!open.has(parts.slice(0, i).join("::"))) return false;
    return true;
  });
  const toggle = (name: string) => setOpen((now) => {
    const next = new Set(now);
    next.has(name) ? next.delete(name) : next.add(name);
    return next;
  });
  const cards = tops.reduce((a, x) => a + x.cards, 0);
  return (
    <section className="sd-mastery" aria-label={copy("Deck mastery", t("stats.decks.question"))}>
      <div className="sd-title">
        <h2>{copy("Deck mastery", t("stats.decks.question"))}</h2>
        <small>{t("stats.count.decks", { count: tops.length, n: num(tops.length) })} · {t("stats.count.cards", { count: cards, n: num(cards) })}</small>
      </div>
      <ul>
        {shown.map((x) => {
          const kids = kidCounts.get(x.name) ?? 0;
          const roll = rollUp(d.rows, x.name), left = studyRemainingCounts(x), name = shortName(x.name);
          const scripted = roll.cards === 0 && roll.scripted > 0 ? s.schedulers.find((k) => k.kind !== "fsrs" && k.decks.some((n) => n === x.name || n.startsWith(x.name + "::"))) : undefined;
          const share = roll.cards ? roll.mature / roll.cards : 0;
          return (
            <li key={x.id} style={{ "--depth": x.depth - root } as CSSProperties}>
              {kids > 0 ? (
                <button type="button" className="sd-twist" aria-expanded={open.has(x.name)} aria-label={t(open.has(x.name) ? "decks.list.collapseAria" : "decks.list.expandAria", { name })} onClick={() => toggle(x.name)}><ChevronRight size={14} aria-hidden /></button>
              ) : <span className="sd-twist" />}
              <button type="button" className="sd-open" onClick={() => navigate(x.name === deck ? `/deck?name=${encodeURIComponent(x.name)}` : `/stats?deck=${encodeURIComponent(x.name)}`)}>
                <Cover deck={x.name} decks={decks} size={32} ownOnly={x.depth > 0} /><b>{name}</b>
                <small>{kids ? t("decks.common.subdecksCount", { count: kids, n: num(kids) }) : t("stats.count.cards", { count: x.cards, n: num(x.cards) })}</small>
              </button>
              {scripted ? <span className="sd-scripted">{scripted.kind === "drill" ? t("stats.decks.drillSummary") : t("stats.decks.ratedSummary", { name: scripted.name })}</span> : (
                <span className="sd-share" title={`${t("stats.state.mature")} · ${num(roll.mature)} / ${num(roll.cards)}`}>
                  <Track value={share} label={`${t("stats.state.mature")} ${pct(share)}`} /><span>{pct(share)}</span>
                </span>
              )}
              <span className="sd-due">
                {([["new", left.new, "countNew"], ["learn", left.learning, "countLearning"], ["review", left.review, "countDue"]] as const).map(([mark, n, key]) => (
                  <span key={mark} data-zero={!n || undefined} title={t(`decks.common.${key}`, { count: n, n: num(n) })}><HomeMark kind={mark} />{num(n)}</span>
                ))}
              </span>
              {x.mode === "study" ? <Orb label={`${t("stats.action.practice")} · ${name}`} onClick={() => navigate(studyUrl(x.name, left.total ? "" : "&ahead=1"))} /> : <span className="sd-orb-gap" />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Everything the page had beyond the overview: strength, tags, skills and concepts, drills, time in the app. */
function Deeper({ s, d, deck }: { s: Stats; d: D; deck?: string }) {
  const { t, copy } = useCopy();
  const tabs: [StatsTab, string][] = [
    ["memory", t("editor.item.tabMemory")],
    ...(s.practice.length ? [["drills", copy("Drills", t("stats.action.practice"))] as [StatsTab, string]] : []),
    ...(!deck ? [["activity", copy("Time", t("stats.time.question"))] as [StatsTab, string]] : []),
  ];
  const [picked, setPicked] = useState<StatsTab>("memory");
  const tab = tabs.some(([id]) => id === picked) ? picked : "memory";
  const studied = s.cards.total - s.cards.new, tagged = d.activeDays >= 4 && s.tagTree.some((x) => x.seen > 0);
  return (
    <section className="sd-more">
      {tabs.length > 1 && <div role="tablist" aria-label={t("stats.title")} className="sd-seg">
        {tabs.map(([id, label], i) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => setPicked(id)}
            onKeyDown={(e) => {
              const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
              if (next == null) return;
              e.preventDefault();
              const index = (next + tabs.length) % tabs.length;
              setPicked(tabs[index][0]);
              e.currentTarget.parentElement?.querySelectorAll("button")[index].focus();
            }}>{label}</button>
        ))}
      </div>}
      {tab === "memory" && (
        <div className="sd-flow">
          {deck && <Skills deck={deck} />}
          {deck && <Concepts deck={deck} />}
          {studied > 0 && <StrengthSection stats={s} deck={deck} />}
          {tagged && <WeakTags stats={s} target={d.target} deck={deck} />}
          {s.schedulers.some((x) => x.kind !== "fsrs") && <Schedulers list={s.schedulers} />}
        </div>
      )}
      {tab === "drills" && <div className="sd-flow">{s.practice.map((p) => <PracticePanel key={p.cardId} card={p} />)}</div>}
      {tab === "activity" && (
        <div className="sd-flow" data-activity-stats>
          {d.totalAnswers > 0 && (
            <Section icon={Timer} q={t("stats.time.question")} a={rich(d.totalMs - d.weekMs < 60000
              ? t("stats.time.answerWeekOnly", { week: fmtDuration(d.weekMs) })
              : t("stats.time.answer", { week: fmtDuration(d.weekMs), total: fmtDuration(d.totalMs), count: weeksOf(s), n: num(weeksOf(s)) }))}>
              <DayBars stats={s} d={d} />
              <Foot>{t("stats.time.foot")}</Foot>
            </Section>
          )}
          <ActivityStats />
        </div>
      )}
    </section>
  );
}
