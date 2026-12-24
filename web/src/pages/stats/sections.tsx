import { useMemo, useState, type ReactNode } from "react";
import { ChartColumn, ChartLine, Check, Clock3, Layers, Target } from "lucide-react";
import { Bars, Keys, StackBar, TargetBar, fmtDay, fmtDuration, hourName, parseDay, type Part } from "@/components/stats-charts";
import { Histogram, crossing, spanWord } from "@/components/stats-viz";
import type { Stats } from "@/lib/api";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { fmtDate, fmtDateTime, t, useI18n } from "@/lib/i18n";
import { useNarrow } from "@/lib/device";
import { usePhone } from "@/lib/phone";
import { type D, type DeckRoll, num, pct, rollUp, shortName, statesParts, studyUrl, weeksOf } from "./model";
import { Empty, Foot, Section, Seg, rich } from "./layout";

// ------------------------------------------------------------------ habits

export function habitSentence(s: Stats, d: D): ReactNode {
  const at = d.hourTotal ? <> {rich(t("stats.habits.busiestHour", { hour: hourName(d.busiest.hour) }))}</> : null;
  if (s.streak) return <>{rich(t("stats.habits.streak", { count: s.streak, n: num(s.streak) }))}{at}</>;
  if (s.bestStreak) return rich(t("stats.habits.noStreakWithBest", { count: s.bestStreak, n: num(s.bestStreak) }));
  return t("stats.habits.noStreakYet");
}

// ------------------------------------------------------------------ forecast

export function ForecastSection({ stats: s, deck, compact }: { stats: Stats; d?: D; deck?: string; compact?: boolean }) {
  const { t } = useI18n();
  const phone = useNarrow();
  const [range, setRange] = useState<14 | 30>(14);
  const f = s.forecast;
  const n = range === 14 ? (phone ? 7 : 14) : 30;
  const shown = f.slice(0, n);
  const total = f.reduce((a, x) => a + x.due, 0);
  const rest = f.slice(2, 8).reduce((a, x) => a + x.due, 0);
  const week = f.slice(1, 8);
  const bi = week.reduce((m, x, i) => (x.due > week[m].due ? i : m), 0) + 1;
  // The exam deadline falls on a forecast day: the marker sits at the matching fraction of that day.
  let mark: { at: number; label: string } | null = null;
  let after = false;
  if (s.deadline) {
    const dl = new Date(s.deadline);
    for (let i = 0; i < shown.length; i++) {
      const start = parseDay(shown[i].day), next = new Date(start);
      next.setDate(next.getDate() + 1);
      if (dl < start) break;
      if (dl < next) {
        mark = { at: i + (dl.getTime() - start.getTime()) / (next.getTime() - start.getTime()), label: t("stats.forecast.exam") };
        break;
      }
    }
    after = !mark && dl > parseDay(f[0].day);
  }
  const labels = shown.map((x, i) => {
    const day = parseDay(x.day);
    if (i === 0) return t("stats.day.today");
    if (n > 14) return i % 7 === 0 ? fmtDate(day, { month: "short", day: "numeric" }) : "";
    if (phone) return fmtDate(day, { weekday: "short" });
    if (compact) return fmtDate(day, { weekday: "narrow" });
    return i === 1 ? t("stats.day.tmrw") : fmtDate(day, { weekday: "short" });
  });
  const bd = parseDay(f[bi]?.day ?? f[0].day);
  return (
    <Section
      icon={ChartColumn} q={t("stats.forecast.question")}
      aside={<Seg<14 | 30> label={t("stats.forecast.rangeAria")} value={range} onChange={setRange} options={[[14, phone ? t("stats.forecast.rangeWeek") : t("stats.forecast.rangeTwoWeeks")], [30, t("stats.forecast.range30Days")]]} />}
      a={
        total ? (
          <>
            {rich(t("stats.forecast.answer", { tomorrow: num(f[1]?.due ?? 0), rest: num(rest) }))}
            {bi > 1 && f[bi].due > 0 ? ` ${t("stats.forecast.busiestDay", { date: fmtDate(bd, { weekday: "short", month: "short", day: "numeric" }) })}` : ""}
          </>
        ) : (
          t("stats.forecast.emptyAnswer")
        )
      }
    >
      {total > 0 ? (
        <Bars
          label={t("stats.forecast.chartAria", { count: n, n: num(n) })}
          values={shown.map((x) => x.due)}
          labels={labels}
          height={phone ? 176 : compact ? 186 : 165}
          capFirst
          mark={mark}
          startLabels={n > 14}
          hot={(i) => i === 0}
          strong={(i) => i < 2}
          showValues={() => n <= 14}
          tip={(i) => [
            i === 0 ? t("stats.day.today") : i === 1 ? t("stats.day.tomorrow") : fmtDay(shown[i].day),
            i === 0 && s.overdue
              ? t("stats.forecast.tipDueWithOverdue", { count: shown[i].due, n: num(shown[i].due), overdue: num(s.overdue) })
              : t("stats.forecast.tipDue", { count: shown[i].due, n: num(shown[i].due) }),
          ]}
        />
      ) : (
        <Empty>{t("stats.forecast.empty")}</Empty>
      )}
      {(s.overdue > 0 || s.deadline || !deck) && total > 0 && (
        <Foot>
          {s.overdue > 0 && <>{t("stats.forecast.footOverdue", { count: s.overdue, n: num(s.overdue) })} </>}
          {s.deadline && (
            <>
              {t(
                new Date(s.deadline) < new Date()
                  ? "stats.forecast.footDeadlinePassed"
                  : after
                    ? "stats.forecast.footDeadlineAfter"
                    : "stats.forecast.footDeadline",
                {
                  date: fmtDateTime(s.deadline, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
                  hours: num(s.deadlineMargin),
                },
              )}{" "}
            </>
          )}
          {!deck && !s.deadline && t("stats.forecast.footPickDeck")}
        </Foot>
      )}
    </Section>
  );
}

export function stopSentence(s: Stats, target: number): ReactNode {
  const at30 = s.curve.find((p) => p.days === 30)?.recall ?? s.curve[s.curve.length - 1].recall;
  const cross = crossing(s.curve, target);
  if (cross === 0) return rich(t("stats.curve.alreadyUnder", { pct: pct(at30) }));
  if (cross == null) return t("stats.curve.stayAbove", { span: spanWord(s.curve[s.curve.length - 1].days), target: Math.round(target * 100) });
  return rich(t("stats.curve.dropUnder", { target: Math.round(target * 100), span: spanWord(cross), pct: pct(at30) }));
}

export function WeakSection({ stats: s, d, deck, weak, early }: { stats: Stats; d: D; deck?: string; weak: DeckRoll[]; early: boolean }) {
  const { t } = useI18n();
  const tagsSeen = s.tagTree.some((tag) => tag.seen > 0);
  const [view, setView] = useState<"decks" | "tags">(weak.length >= 2 || !tagsSeen ? "decks" : "tags");
  const [all, setAll] = useState(false);
  const target = d.target;
  if (early)
    return (
      <Section icon={Target} q={t("stats.weak.question")} a={t("stats.weak.tooEarly")}>
        <Foot className="mt-0">{rich(t("stats.weak.earlyFoot", { date: fmtDay(d.back(-(5 - d.activeDays))) }))}</Foot>
      </Section>
    );
  if (!weak.length && !tagsSeen) return null;
  const v = weak.length ? view : "tags";
  const switcher = weak.length && tagsSeen ? <Seg<"decks" | "tags"> label={t("stats.weak.viewAria")} value={view} onChange={setView} options={[["decks", t("stats.weak.viewDecks")], ["tags", t("stats.weak.viewTags")]]} /> : undefined;
  if (v === "tags") return <WeakTags stats={s} target={target} deck={deck} aside={switcher} />;
  const shown = all ? weak : weak.slice(0, 5);
  const w = weak[0];
  return (
    <Section icon={Target} q={t("stats.weak.question")} aside={switcher} a={rich(t("stats.weak.weakestDeck", { deck: shortName(w.deck), recall: pct(w.recall) }))}>
      <div className="flex flex-col">
        {shown.map((r) => {
          const parent = r.deck.includes("::") ? shortName(r.deck.slice(0, r.deck.lastIndexOf("::"))) : null;
          return (
            <WeakRow
              key={r.deck}
              name={shortName(r.deck)}
              sub={
                deck
                  ? t("stats.weak.subDeckScope", { studied: num(r.seen), due: num(r.due) })
                  : parent
                    ? t("stats.weak.subWithParent", { parent, due: num(r.due) })
                    : t("stats.weak.subDueOnly", { due: num(r.due) })
              }
              recall={r.recall!}
              target={target}
              action={r.due ? t("stats.action.reviewCount", { n: num(r.due) }) : t("stats.action.practice")}
              onAction={() => navigate(studyUrl(r.deck, r.due ? "" : "&ahead=1"))}
              onOpen={() => navigate(`/stats?deck=${encodeURIComponent(r.deck)}`)}
            />
          );
        })}
      </div>
      {weak.length > 5 && (
        <button type="button" className="stats-chip" onClick={() => setAll(!all)}>
          {all ? t("stats.action.showFewer") : t("stats.action.showAll", { n: num(weak.length) })}
        </button>
      )}
      <Foot>{t("stats.weak.decksFoot", { target: Math.round(target * 100) })}</Foot>
    </Section>
  );
}

function WeakRow({ name, sub, recall, target, action, onAction, onOpen }: { name: ReactNode; sub: ReactNode; recall: number; target: number; action: string; onAction(): void; onOpen?(): void }) {
  return (
    <div className="stats-weak-row grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_56px_116px] items-center gap-x-3.5 gap-y-1.5 border-t py-4 first:border-t-0 first:pt-1 @max-[680px]:grid-cols-[minmax(0,1fr)_auto_auto] @max-[680px]:gap-2.5 @max-[680px]:px-0 @max-[680px]:py-3.5">
      <button type="button" onClick={onOpen} disabled={!onOpen} className="min-w-0 text-left enabled:hover:opacity-80">
        <b className="block truncate text-[15px] font-medium">{name}</b>
        <small className="block truncate text-[12.5px] text-muted-foreground">{sub}</small>
      </button>
      <div className="@max-[680px]:col-span-3 @max-[680px]:row-start-2 @max-[680px]:mt-3">
        <TargetBar value={recall} target={target} />
      </div>
      <span className="tabular text-right text-[15px] font-medium @max-[680px]:text-base">{pct(recall)}</span>
      <button type="button" onClick={onAction} className="stats-chip justify-self-end">
        {action}
      </button>
    </div>
  );
}

/** Weak spots by tag, with the tag groups as chips: a row opens those cards in Browse. */
export function WeakTags({ stats: s, target, deck, aside }: { stats: Stats; target: number; deck?: string; aside?: ReactNode }) {
  const { t } = useI18n();
  const tree = s.tagTree;
  const roots = useMemo(() => tree.filter((item) => item.depth === 0 && tree.some((x) => x.tag.startsWith(item.tag + "::"))).sort((a, b) => b.cards - a.cards), [tree]);
  const [group, setGroup] = useState("__leaf");
  const [all, setAll] = useState(false);
  const inGroup = group === "__leaf" ? tree.filter((item) => item.direct) : tree.filter((item) => item.tag.startsWith(group + "::"));
  const seen = inGroup.filter((item) => item.seen > 0).sort((a, b) => a.recall! - b.recall! || b.seen - a.seen);
  const unseen = inGroup.filter((item) => item.seen === 0).length;
  const shown = all ? seen : seen.slice(0, 5);
  const scope = deck ? `deck:"${deck}" ` : "";
  return (
    <Section
      icon={Target} q={t("stats.weak.question")}
      aside={aside}
      a={
        seen[0]
          ? rich(t("stats.weak.weakestTag", { tag: seen[0].tag.split("::").pop()!, recall: pct(seen[0].recall) }), {
              b: (c) => <b className="break-words">{c}</b>,
            })
          : t("stats.weak.noStudiedTags")
      }
    >
      {roots.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("stats.weak.tagGroupAria")}>
          {[["__leaf", t("stats.weak.everyTag")], ...roots.map((r) => [r.tag, r.tag])].map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={group === k} onClick={() => setGroup(k)} className="stats-chip">
              {l}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-col">
        {shown.map((item) => {
          const label = group === "__leaf" ? item.tag : item.tag.slice(group.length + 2);
          return (
            <WeakRow
              key={item.tag}
              name={label}
              sub={
                item.seen === item.cards
                  ? t("stats.count.cards", { count: item.cards, n: num(item.cards) })
                  : t("stats.weak.tagCardsStudied", { seen: num(item.seen), count: item.cards, total: num(item.cards) })
              }
              recall={item.recall!}
              target={target}
              action={t("stats.action.browse")}
              onAction={() => navigate(`/browse?q=${encodeURIComponent(`${scope}tag:${item.tag}`)}`)}
              onOpen={() => navigate(`/browse?q=${encodeURIComponent(`${scope}tag:${item.tag}`)}`)}
            />
          );
        })}
      </div>
      {!seen.length && <Empty>{t("stats.weak.tagsEmpty")}</Empty>}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        {seen.length > 5 && (
          <button type="button" className="stats-chip" onClick={() => setAll(!all)}>
            {all ? t("stats.action.showFewer") : t("stats.action.showAll", { n: num(seen.length) })}
          </button>
        )}
        {unseen > 0 && <span>{t("stats.weak.tagsUnseen", { count: unseen, n: num(unseen) })}</span>}
      </div>
      <Foot>{t("stats.weak.tagsFoot", { target: Math.round(target * 100) })}</Foot>
    </Section>
  );
}

// ------------------------------------------------------------------ quieter sections

export function HoursSection({ stats: s, d, q }: { stats: Stats; d: D; q?: string }) {
  const { t } = useI18n();
  const late = d.lateShare > 0.5;
  const hot = (h: number) => (late ? d.LATE.includes(h) : h === d.busiest.hour);
  return (
    <Section
      icon={Clock3} q={q ?? t("stats.hours.question")}
      a={rich(late ? t("stats.hours.answerLate", { pct: Math.round(d.lateShare * 100) }) : t("stats.hours.answerUsually", { hour: hourName(d.busiest.hour) }))}
    >
      <Bars
        label={t("stats.hours.chartAria")}
        values={s.hours.map((h) => h.reviews)}
        labels={s.hours.map((h) => (h.hour % 6 === 0 ? hourName(h.hour) : ""))}
        startLabels
        height={136}
        hot={hot}
        tip={(i) => {
          const h = s.hours[i];
          const share = Math.round((h.reviews / d.hourTotal) * 100);
          return [
            hourName(h.hour),
            h.reviews
              ? h.rated
                ? t("stats.hours.tipWithRated", { share, notAgain: Math.round((h.passed / h.rated) * 100) })
                : t("stats.hours.tipShare", { share })
              : t("stats.hours.tipNothing"),
          ];
        }}
      />
      <Foot>
        {t("stats.hours.foot", { count: weeksOf(s), n: num(weeksOf(s)) })}
        {d.sharpest && (
          <>
            {" "}
            {rich(t("stats.hours.sharpest", { hour: hourName(d.sharpest.hour), pct: Math.round((d.sharpest.passed / d.sharpest.rated) * 100) }))}
          </>
        )}
      </Foot>
    </Section>
  );
}

export function DayBars({ d }: { stats: Stats; d: D }) {
  const { t } = useI18n();
  const days = Array.from({ length: 30 }, (_, i) => d.back(29 - i));
  const ms = days.map((k) => d.byDay.get(k)?.ms ?? 0);
  return (
    <Bars
      label={t("stats.time.chartAria")}
      values={ms.map((v) => Math.round(v / 6000) / 10)}
      labels={days.map((k, i) => (i === 29 ? t("stats.day.todayLower") : (29 - i) % 7 === 0 && i > 2 ? fmtDay(k, { month: "short", day: "numeric" }) : ""))}
      height={136}
      hot={(i) => i === 29}
      strong={(i) => i === 29}
      tip={(i) => [i === 29 ? t("stats.day.today") : fmtDay(days[i]), ms[i] ? fmtDuration(ms[i]) : t("stats.heatmap.noStudy")]}
    />
  );
}

export function AnswersSection({ stats: s }: { stats: Stats; d?: D }) {
  const { t } = useI18n();
  const r = s.ratings, total = r.again + r.hard + r.good + r.easy;
  const parts: Part[] = [
    { key: "again", label: t("stats.rating.again"), value: r.again, color: "var(--again)" },
    { key: "hard", label: t("stats.rating.hard"), value: r.hard, color: "var(--hard)" },
    { key: "good", label: t("stats.rating.good"), value: r.good, color: "var(--good)" },
    { key: "easy", label: t("stats.rating.easy"), value: r.easy, color: "var(--easy)" },
  ];
  const top = parts.reduce((a, b) => (b.value > a.value ? b : a));
  const v = s.verdicts, vt = v.correct + v.partial + v.incorrect + v.ungraded;
  const vparts: Part[] = [
    { key: "correct", label: t("stats.verdict.correct"), value: v.correct, color: "var(--good)" },
    { key: "partial", label: t("stats.verdict.partial"), value: v.partial, color: "var(--hard)" },
    { key: "incorrect", label: t("stats.verdict.incorrect"), value: v.incorrect, color: "var(--again)" },
    { key: "ungraded", label: t("stats.verdict.ungraded"), value: v.ungraded, color: "var(--muted-foreground)" },
  ];
  return (
    <Section icon={Check} q={t("stats.answers.question")} a={total ? rich(t("stats.answers.topRating", { rating: top.label, pct: Math.round((top.value / total) * 100) })) : t("stats.answers.none")}>
      {total > 0 ? (
        <>
          <StackBar big parts={parts} label={t("stats.answers.ratingsAria")} />
          <Keys parts={parts} show="share" />
          <Foot>{t("stats.answers.foot", { count: weeksOf(s), n: num(weeksOf(s)) })}</Foot>
        </>
      ) : (
        <Empty>{t("stats.answers.empty")}</Empty>
      )}
      {vt > 0 && (
        <div className="mt-5">
          <div className="mb-2.5 text-[13px] font-medium">{t("stats.answers.gradedHeading")}</div>
          <StackBar parts={vparts} label={t("stats.answers.verdictsAria")} />
          <Keys parts={vparts} show="share" />
        </div>
      )}
    </Section>
  );
}

export function StrengthSection({ stats: s, deck }: { stats: Stats; deck?: string }) {
  const { t } = useI18n();
  const scope = deck ? `deck:"${deck}" ` : "";
  const names = [
    t("stats.strength.bin.under1d"),
    t("stats.strength.bin.1to3d"),
    t("stats.strength.bin.3to7d"),
    t("stats.strength.bin.1to3wk"),
    t("stats.strength.bin.3to8wk"),
    t("stats.strength.bin.2to6mo"),
    t("stats.strength.bin.over6mo"),
  ];
  return (
    <Section
      icon={ChartLine} q={t("stats.strength.question")}
      a={rich(t("stats.strength.answer", { count: s.cards.mature, n: num(s.cards.mature), target: Math.round((s.desiredRetention ?? 0.9) * 100) }))}
    >
      <Histogram
        label={t("stats.strength.chartAria")}
        height={110}
        bars={s.stability.map((b, i) => ({
          key: names[i] ?? String(i),
          value: b.cards,
          label: names[i],
          color: "var(--highlight)",
          tip: t("stats.strength.barTip", { count: b.cards, n: num(b.cards), span: names[i] ?? String(i) }),
        }))}
        onPick={(i) => {
          const lo = i ? s.stability[i - 1].upTo! : 0, hi = s.stability[i].upTo;
          navigate(`/browse?q=${encodeURIComponent(`${scope}-is:new prop:stability>=${lo}${hi == null ? "" : ` prop:stability<${hi}`}`)}`);
        }}
      />
    </Section>
  );
}

export function DecksSection({ stats: s, d }: { stats: Stats; d: D }) {
  const { t } = useI18n();
  const phone = usePhone();
  const [all, setAll] = useState(false);
  const tops = [...new Set(d.rows.map((r) => r.deck.split("::")[0]))];
  if (tops.length < 2) return null;
  const rolls = tops.map((name) => rollUp(d.rows, name));
  const schedOf = (deck: string) => s.schedulers.find((x) => x.kind !== "fsrs" && x.decks.some((n) => n === deck || n.startsWith(deck + "::")));
  const ranked = rolls.filter((r) => r.recall != null && r.cards > 0).sort((a, b) => a.recall! - b.recall!);
  return (
    <Section icon={Layers} q={t("stats.decks.question")} a={ranked[0] ? rich(t("stats.decks.answer", { deck: shortName(ranked[0].deck), recall: pct(ranked[0].recall) })) : t("stats.decks.empty")}>
      <div className="flex flex-col">
        {(phone && !all ? rolls.slice(0, 6) : rolls).map((r) => {
          const script = r.cards === 0 && r.scripted > 0 ? schedOf(r.deck) : undefined;
          return (
            <button key={r.deck} type="button" onClick={() => navigate(`/stats?deck=${encodeURIComponent(r.deck)}`)} className="grid grid-cols-[minmax(0,170px)_minmax(0,1fr)_minmax(54px,max-content)] items-center gap-3 border-t py-[9px] text-left first:border-t-0 first:pt-0 hover:opacity-80 @max-[680px]:grid-cols-[minmax(0,1fr)_auto] @max-[680px]:gap-x-2.5 @max-[680px]:gap-y-2 @max-[680px]:py-3">
              <span className="truncate text-[13.5px] font-medium @max-[680px]:text-[14.5px]">{shortName(r.deck)}</span>
              <span className="min-w-0 @max-[680px]:col-span-2 @max-[680px]:row-start-2">
                {script ? (
                  <span className="text-[12.5px] text-muted-foreground">
                    {script.kind === "drill" ? t("stats.decks.drillSummary") : t("stats.decks.ratedSummary", { name: script.name })}
                  </span>
                ) : (
                  <StackBar parts={statesParts(r)} label={t("stats.decks.barAria", { deck: r.deck })} />
                )}
              </span>
              <span className={cn("tabular text-right text-sm font-medium @max-[680px]:text-[15px]", r.recall != null && r.recall < 0.85 && "text-muted-foreground")}>
                {script ? (script.kind === "drill" ? t("stats.decks.badgeDrill") : t("stats.decks.badgeRated")) : r.recall == null ? t("stats.decks.badgeNew") : pct(r.recall)}
              </span>
            </button>
          );
        })}
      </div>
      {phone && rolls.length > 6 && <button type="button" className="stats-chip mt-3" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t("stats.action.showFewer") : t("stats.action.showAll", { n: num(rolls.length) })}</button>}
      <Foot>{t("stats.decks.foot")}</Foot>
    </Section>
  );
}
