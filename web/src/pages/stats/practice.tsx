import { useState } from "react";
import { Activity, CalendarDays, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Gauge, Heatmap, fmtDay, fmtDuration } from "@/components/stats-charts";
import { Histogram, ProgressChart } from "@/components/stats-viz";
import type { PracticeCard, StatsScheduler, Stats } from "@/lib/api";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { fmtFixed, fmtFixedPercent, useI18n } from "@/lib/i18n";
import { useNarrow } from "@/lib/device";
import { type D, WEEKS, num, pct, shortName, studyUrl, weeksOf } from "./model";
import { A, Empty, Foot, Kv, Q, Row2, Section, Seg, Stack, rich } from "./layout";
import { AnswersSection, ForecastSection, HoursSection, habitSentence } from "./sections";

// ------------------------------------------------------------------ measured cards (drills)

/** One measured card: pick a metric, see every run, the average of the last five and the best. */
export function PracticePanel({ card, q }: { card: PracticeCard; q?: string }) {
  const { t } = useI18n();
  const [key, setKey] = useState(card.metrics[0]?.key);
  const m = card.metrics.find((x) => x.key === key) ?? card.metrics[0];
  if (!m || !m.points.length) return null;
  const p = m.points.map((x) => x.value);
  const fmt = (v: number) => m.unit === "%" ? fmtFixedPercent(v / 100, m.digits) : `${fmtFixed(v, m.digits)}${m.unit ? ` ${m.unit}` : ""}`;
  const av = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const k = Math.min(5, Math.max(1, Math.floor(p.length / 2)));
  const a0 = av(p.slice(0, k)), a1 = av(p.slice(-k));
  const diff = Number((a1 - a0).toFixed(m.digits));
  const up = m.better === "lower" ? diff < 0 : diff > 0;
  const best = m.better === "lower" ? Math.min(...p) : Math.max(...p);
  return (
    <Section
      icon={Activity} q={q ?? shortName(card.deck)}
      label={q ?? `${shortName(card.deck)}: ${card.title}`}
      aside={<span className="text-xs text-muted-foreground">{t("stats.count.runs", { count: card.sessions, n: num(card.sessions) })}</span>}
      a={
        p.length > 1
          ? rich(
              q
                ? t("stats.practice.average", { from: fmt(a0), to: fmt(a1), count: p.length, n: num(p.length) })
                : t("stats.practice.averageWithTitle", { title: card.title.replace(/[.:]\s*$/, ""), from: fmt(a0), to: fmt(a1), count: p.length, n: num(p.length) }),
            )
          : rich(t("stats.practice.oneRun", { value: fmt(p[0]) }))
      }
    >
      {card.metrics.length > 1 && (
        <div className="mb-4">
          <Seg<string> label={t("stats.practice.metricAria")} value={m.key} onChange={setKey} options={card.metrics.map((x) => [x.key, x.label])} />
        </div>
      )}
      <div className="mb-[18px] grid grid-cols-3 gap-3">
        {[
          [t("stats.practice.lastRun"), fmt(p[p.length - 1]), ""],
          [t("stats.practice.best"), fmt(best), "text-[var(--stats-accent)]"],
          [t("stats.practice.lastVsFirst", { count: k, n: num(k) }), p.length > 1 ? `${diff > 0 ? "+" : diff < 0 ? "−" : ""}${fmtFixed(Math.abs(diff), m.digits)}` : "—", up ? "text-[var(--stats-accent)]" : ""],
        ].map(([l, v, c]) => (
          <div key={l} className="flex min-w-0 flex-col gap-[3px]">
            <span className="text-pretty text-[12.5px] font-medium leading-tight text-muted-foreground">{l}</span>
            <b className={cn("stats-heading tabular text-[clamp(20px,6cqw,32px)] leading-none", c)}>{v}</b>
          </div>
        ))}
      </div>
      <ProgressChart points={m.points} better={m.better} unit={m.unit} digits={m.digits} height={220} />
      <Foot>{card.scheduler !== "fsrs" ? t("stats.practice.footDrill") : t("stats.practice.foot")}</Foot>
    </Section>
  );
}

export function DrillBody({ stats: s, d, deck }: { stats: Stats; d: D; deck: string }) {
  const { t } = useI18n();
  const phone = useNarrow();
  const runs = s.days.reduce((a, x) => a + (x.runs ?? 0) + x.reviews, 0);
  const first = s.days.find((x) => d.act(x) > 0)?.day;
  const avgMs = runs > 0 ? d.totalMs / runs : 0;
  const avgM = Math.round(avgMs / 60000);
  const perRun = avgMs >= 60000 ? fmtDuration(avgMs) : avgM < 1 ? (avgMs > 0 ? "<1" : "0") : num(avgM);
  return (
    <Stack>
      {s.practice.length ? (
        s.practice.map((p, i) => <PracticePanel key={p.cardId} card={p} q={s.practice.length === 1 && i === 0 ? t("stats.drill.question") : undefined} />)
      ) : (
        <Section q={t("stats.drill.question")} a={t("stats.drill.emptyAnswer")}>
          <Button className="stats-cta" onClick={() => navigate(studyUrl(deck))}><Play className="size-[15px] fill-current" />{t("stats.drill.practiceOnce")}</Button>
        </Section>
      )}
      {runs > 0 && (
        <Row2>
          <HoursSection stats={s} d={d} q={t("stats.drill.whenQuestion")} />
          <Section q={t("stats.drill.howMuchQuestion")}>
            <Kv
              className="mt-1.5 mb-2.5"
              items={[
                { value: num(runs), label: first ? t("stats.drill.runsSince", { date: fmtDay(first, { month: "short", day: "numeric" }) }) : t("stats.drill.runs") },
                { value: perRun, label: t("stats.drill.perRun") },
                { value: fmtDuration(d.totalMs), label: t("stats.drill.inTotal") },
              ]}
            />
            <Foot>{t("stats.drill.foot", { count: weeksOf(s), n: num(weeksOf(s)) })}</Foot>
          </Section>
        </Row2>
      )}
      <Section q={t("stats.drill.whichDaysQuestion")} a={habitSentence(s, d)}>
        {d.totalAnswers ? <Heatmap days={s.days} weeks={WEEKS} today={s.today.day} phone={phone} /> : <Empty>{t("stats.practice.heatmapEmpty")}</Empty>}
      </Section>
    </Stack>
  );
}

// ------------------------------------------------------------------ rated script schedulers (Leitner)

export function RatedBody({ stats: s, d, deck, summary }: { stats: Stats; d: D; deck: string; summary: StatsScheduler }) {
  const { t } = useI18n();
  const phone = useNarrow();
  const due = s.forecast[0]?.due ?? 0;
  const g = summary.groups;
  const groupTotal = g ? g.bins.reduce((a, b) => a + b.cards, 0) + g.other : 0;
  return (
    <Stack>
      <section aria-label={t("stats.rated.question")} className="@container grid items-stretch gap-x-11 gap-y-6 @min-[860px]:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <Q>{t("stats.rated.question")}</Q>
          <A>{summary.rated ? rich(t("stats.rated.answer", { pct: pct(summary.passRate), count: weeksOf(s), n: num(weeksOf(s)) })) : t("stats.rated.noAnswers")}</A>
          {summary.passRate != null && <Gauge value={summary.passRate} target={d.target} />}
          <Foot>{t("stats.rated.foot", { name: summary.name })}</Foot>
        </div>
        <div className="flex min-w-0 flex-col justify-between gap-5">
          <div className="flex flex-col gap-3">
            <Q>{t("stats.today.title")}</Q>
            <Kv items={[{ value: num(due), label: t("stats.today.dueNow") }, { value: num(summary.cards), label: t("stats.rated.cardsLabel") }, { value: num(summary.new), label: t("stats.rated.notSeenYet") }]} />
            {s.overdue > 0 && <p className="text-[13px] text-muted-foreground">{t("stats.today.overdue", { count: s.overdue, n: num(s.overdue) })}</p>}
          </div>
          <Button className="stats-cta self-start" disabled={!due && !summary.new} onClick={() => navigate(studyUrl(deck))}>
            <Play className="size-[15px] fill-current" />{due ? t("stats.action.practiceCount", { n: num(due) }) : t("stats.action.practice")}
          </Button>
        </div>
      </section>

      <Section icon={CalendarDays} q={t("stats.habits.question")} a={habitSentence(s, d)}>
        {d.totalAnswers ? <Heatmap days={s.days} weeks={WEEKS} today={s.today.day} phone={phone} /> : <Empty>{t("stats.practice.heatmapEmpty")}</Empty>}
      </Section>

      {g && (
        <Section q={t("stats.rated.groupsQuestion", { group: g.label.toLowerCase() })} a={groupTotal ? rich(t("stats.rated.groupsAnswer", { count: groupTotal, n: num(groupTotal) })) : undefined}>
          {groupTotal ? (
            <>
              <Histogram
                label={t("stats.rated.groupsChartAria", { group: g.label })}
                height={120}
                bars={g.bins.map((b) => ({
                  key: b.key,
                  value: b.cards,
                  label: b.key,
                  color: "var(--highlight)",
                  tip: t("stats.rated.groupsBarTip", { group: g.label, bin: b.key, count: b.cards, n: num(b.cards) }),
                }))}
              />
              {g.other > 0 && <Foot>{t("stats.rated.groupsOther", { count: g.other, n: num(g.other), group: g.label.toLowerCase() })}</Foot>}
            </>
          ) : (
            <Empty>{t("stats.rated.groupsEmpty", { group: g.label.toLowerCase() })}</Empty>
          )}
        </Section>
      )}

      <ForecastSection stats={s} d={d} deck={deck} />

      {d.totalAnswers > 0 && (
        <Row2>
          <AnswersSection stats={s} d={d} />
          <HoursSection stats={s} d={d} q={t("stats.rated.whenQuestion")} />
        </Row2>
      )}
    </Stack>
  );
}
