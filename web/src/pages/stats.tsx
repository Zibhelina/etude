// Stats (Etude 3, "Answers"): every section asks a plain question, answers it in one sentence, and puts
// the chart under it. Memory and today first, then habits, the forecast, the forgetting curve and weak spots;
// quieter sections after. Each scheduler gets its own page: FSRS has a memory model, a rated script
// (Leitner) has due dates and ratings but no recall, a drill is measured by its runs.
// Desktop is one open page (figures, a year of activity, charts, decks) with the deeper sections in tabs under it;
// phones keep the tabbed questions.
import { Action, ChoiceContent, ChoiceTrigger, PageTitle } from "@/components/ui/workspace";
import { FlashcardsDesktopNav, FlashcardsSubpageNav } from "@/components/flashcards-subpages";
import { Fragment, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { studyRemainingCounts } from "@/lib/study-counts";
import { Activity, BookOpen, CalendarDays, ChartColumn, ChartLine, Check, ChevronDown, ChevronRight, Clock3, Database, FileCode, FileText, Globe, Layers, Library, MessageCircle, Play, Plus, Search, Shapes, SquareKanban, Target, Timer, TrendingDown, X, type LucideIcon } from "lucide-react";
import { useDeckComposer } from "./deck-helpers";
import "./collection-empty.css";
import "./stats-ui.css";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectItem, SelectSeparator, SelectValue } from "@/components/ui/select";
import { Bars, ChartTip, Gauge, Heatmap, Keys, StackBar, TargetBar, dayKey, fmtDay, fmtDuration, hourName, parseDay, type Part } from "@/components/stats-charts";
import { ForgettingCurve, Histogram, ProgressChart, crossing, spanWord } from "@/components/stats-viz";
import { api, type ActivityKind, type ActivitySummary, type ConceptMap, type DeckNode, type LearnerSummary, type PracticeCard, type StatsScheduler, type Stats, type StatsDeck } from "@/lib/api";
import { navigate } from "@/lib/router";
import { DeckIcon } from "@/components/deck-icon";
import { HomeMark } from "@/components/home-primitives";
import { daysWords } from "@/components/item-memory";
import { defaultEditorialSkin, skinUrl } from "@/lib/deck-skins";
import { hasPicture } from "@/lib/deck-icons";
import { useEtudeSrc } from "@/lib/local-url";
import { cssZoom } from "@/lib/pane-zoom";
import { cn } from "@/lib/utils";
import { fmtDate, fmtDateTime, fmtFixed, fmtFixedPercent, fmtNumber, t, translateApiError, useI18n } from "@/lib/i18n";
import { useNarrow } from "@/lib/device";
import { usePhone } from "@/lib/phone";
import { haptic } from "@/lib/haptics";
import { track } from "@/lib/telemetry";
import { PhoneTitle } from "@/components/phone-shell";
import { PhoneDecksTabs } from "@/components/phone-decks";
import { PhoneLoadError, PhonePickSheet } from "@/components/phone-decks-sheets";
import "./phone-stats.css";

type PhoneStatsRange = "7d" | "30d" | "1y" | "all";
const PHONE_STATS_RANGES: [PhoneStatsRange, string][] = [
  ["7d", "stats.phone.range.7d"],
  ["30d", "stats.phone.range.30d"],
  ["1y", "stats.phone.range.1y"],
  ["all", "stats.phone.range.all"],
];
/** Cards answered in a day, as a share of the busiest day: none, then five steps. */
const HEAT_STEPS = 5;

/** The engine window on phones: ratings, verdicts and the heatmap cover this many weeks. */
const WEEKS = 26;
/** Desktop reads a year, for the 52-week activity grid. */
const YEAR = 365;
const weeksOf = (s: Stats) => Math.round(s.window.days / 7);
const pct = (v: number | null | undefined, digits = 0) => (v == null ? "—" : fmtFixedPercent(v, digits));
const num = (n: number) => fmtNumber(Math.round(n));
/** Renders simple inline tags like `<b>...</b>` from a translated string without HTML injection. */
function rich(text: string, tags: Record<string, (content: string) => ReactNode> = { b: (c) => <b>{c}</b> }): ReactNode {
  const out: ReactNode[] = [];
  const re = /<([a-zA-Z0-9_]+)>([\s\S]*?)<\/\1>/g;
  let last = 0;
  let k = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const render = tags[m[1]];
    out.push(render ? <Fragment key={k++}>{render(m[2])}</Fragment> : m[0]);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
/** Deck names often start with an ordering number ("3 Find it on the table"); the page shows the words. */
const shortName = (deck: string) => deck.split("::").pop()!.replace(/^\d+\s+/, "") || deck.split("::").pop()!;
const studyUrl = (deck?: string, extra = "") => (deck ? `/study?deck=${encodeURIComponent(deck)}${extra}` : `/study${extra ? `?${extra.slice(1)}` : ""}`);

export function StatsPage({ deck, embedded = false }: { deck?: string; embedded?: boolean }) {
  const phone = usePhone();
  // Usage count (only when the person turned usage stats on).
  useEffect(() => track("stats.open"), []);
  const [phoneRange, setPhoneRange] = useState<PhoneStatsRange>("30d");
  const fetchDays = phone ? Math.max(WEEKS * 7, phoneRange === "1y" ? 365 : phoneRange === "all" ? 3650 : WEEKS * 7) : YEAR;
  const [snapshot, setSnapshot] = useState<{ deck?: string; stats: Stats & { hasStudyHistory?: boolean }; decks: DeckNode[] }>();
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision((n) => n + 1);
  const { composer, start } = useDeckComposer(reload, deck);
  const [range, setRange] = useState<RangeKey>("30d");
  useEffect(() => {
    let alive = true;
    setError(null);
    Promise.all([api.stats({ deck }, fetchDays), api.decks()])
      .then(([stats, decks]) => {
        if (alive) setSnapshot({ deck, stats, decks });
      })
      .catch((e) => {
        if (!alive) return;
        const msg = translateApiError((e as Error).message, (e as { code?: string }).code);
        setError(msg);
        if (!phone) toast.error(msg);
      });
    return () => {
      alive = false;
    };
  }, [deck, revision, fetchDays, phone]);

  const stats = snapshot?.deck === deck ? snapshot?.stats : undefined;
  const decks = snapshot?.decks ?? [];
  const scoped = decks.filter((d) => !d.archived && (!deck || d.name === deck));
  // Scheduler totals omit suspended cards. Deck counts include those but never archived cards.
  const active = stats?.schedulers.some((s) => s.cards > 0);
  const hasCards = active || scoped.some((d) => d.cards > 0);
  // Only a positive, scoped queue count warrants a study link. Forecast and unseen ignore limits.
  const ready = scoped.find((d) => d.mode === "study" && studyRemainingCounts(d).total > 0);
  const suspendedHistory = !active && scoped.some((d) => d.cards > d.unseen);
  const empty = !active || stats?.hasStudyHistory === false;
  if (!phone) return (
    <div className={cn("stats-page sd-page", embedded && "is-embedded")}>
      {embedded ? (
        !error && stats && !empty && <DeskRangeBar range={range} onRange={setRange} />
      ) : (
        <DeskHeader deck={deck} decks={decks} hideScope={!!stats && !deck && !hasCards} range={error || (stats && empty) ? null : range} onRange={setRange} />
      )}
      {composer}
      {error ? (
        <div role="alert" className="sd-error">
          <p>{error}</p>
          <Action variant="outline" onClick={reload}>{t("compose.retry")}</Action>
        </div>
      ) : !stats ? <DeskLoading /> : empty ? (
        <div className="sd-more">
          <EmptyState hasCards={hasCards} paused={suspendedHistory} studyDeck={ready?.name} onMake={() => start()} />
          {!deck && <div className="sd-flow" data-activity-stats><ActivityStats onlyRecorded /></div>}
        </div>
      ) : <DeskBody key={revision} base={stats} deck={deck} decks={decks} range={range} onError={setError} />}
    </div>
  );
  return (
    <div className={cn("ui-page stats-page @container mx-auto w-full max-w-[1104px] px-[clamp(18px,4vw,52px)] pb-24", phone && "phone-stats")}>
      {!phone && <FlashcardsSubpageNav current="stats" deck={deck} />}
      <Header deck={deck} decks={decks} hideScope={!deck && !hasCards} phoneRange={phoneRange} onPhoneRangeChange={setPhoneRange} />
      {composer}
      {error && phone ? (
        <PhoneLoadError title={t("stats.phone.loadErrorTitle")} message={error} onRetry={reload} />
      ) : error ? (
        <div role="alert" className="border-t px-6 py-12 text-center text-muted-foreground">
          {error} <Action variant="outline" onClick={reload}>{t("compose.retry")}</Action>
        </div>
      ) : !stats ? (phone ? <PhoneLoading /> : <Loading />) : empty ? (
        <Stack>
          <EmptyState hasCards={hasCards} paused={suspendedHistory} studyDeck={ready?.name} onMake={() => start()} />
          {!deck && <div className="stats-flow !py-0" data-activity-stats><ActivityStats onlyRecorded /></div>}
        </Stack>
      ) : <Body stats={stats} deck={deck} canStudy={!!ready} phoneRange={phoneRange} />}
    </div>
  );
}

function Header({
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
  const phone = usePhone();
  const [sheetOpen, setSheetOpen] = useState(false);
  const scope = (v: string) => navigate(v === "__all" ? "/stats" : `/stats?deck=${encodeURIComponent(v)}`, { replace: true });
  const live = decks.filter((d) => !d.archived);
  const label = deck ? (deck.split("::").pop() || deck) : t("stats.scope.allDecks");

  if (phone) {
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

  return (
    <header className="mb-5 flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-5 gap-y-1">
        <PageTitle>{t("stats.title")}</PageTitle>
        <span className="text-[13px] text-muted-foreground">{fmtDate(new Date(), { weekday: "long", month: "short", day: "numeric" })}</span>
      </div>
      {!hideScope && (
        <Select value={deck ?? "__all"} onValueChange={scope}>
          <ChoiceTrigger aria-label={t("stats.scope.aria")} className="shrink-0" style={{ maxWidth: "min(44%, 300px)" }}>
            <Library aria-hidden />
            <SelectValue />
          </ChoiceTrigger>
          <ChoiceContent align="end">
            <SelectItem value="__all">{t("stats.scope.allDecks")}</SelectItem>
            {live.length > 0 && <SelectSeparator />}
            {live.map((d) => (
              <SelectItem key={d.id} value={d.name}>
                <span style={{ paddingLeft: d.depth * 14 }}>{d.name.split("::").pop()}</span>
              </SelectItem>
            ))}
            {deck && !live.some((d) => d.name === deck) && <SelectItem value={deck}>{deck}</SelectItem>}
          </ChoiceContent>
        </Select>
      )}
    </header>
  );
}

/** Stands in for the phone page at its real size: figures, heatmap, bars. */
function PhoneLoading() {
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

function Loading() {
  return (
    <div aria-busy className="stats-flow">
      <div className="flex gap-6 py-4">{[68, 56, 44].map((width) => <span key={width} className="et-shimmer h-3 rounded-full" style={{ width }} />)}</div>
      <div className="stats-pair items-center">
        <div className="grid gap-6">
          <div className="et-shimmer h-14 w-36 rounded-xl" />
          <div className="et-shimmer h-3 w-4/5 rounded-full" />
          <div className="et-shimmer h-11 w-44 rounded-full" />
        </div>
        <div className="grid gap-10">{[95, 80, 90].map((width) => <div key={width} className="et-shimmer h-3 rounded-full" style={{ width: `${width}%` }} />)}</div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ layout pieces

function Section({ q, a, aside, children, className, label, icon }: { q: ReactNode; a?: ReactNode; aside?: ReactNode; children?: ReactNode; className?: string; label?: string; icon?: LucideIcon }) {
  return (
    <section aria-label={label ?? (typeof q === "string" ? q : undefined)} className={cn("@container min-w-0", className)}>
      <Q icon={icon} aside={aside}>{q}</Q>
      {a && <A>{a}</A>}
      {children}
    </section>
  );
}

function Q({ children, aside, icon: Icon = ChartColumn }: { children: ReactNode; aside?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-2 text-[13px] text-muted-foreground">
      <h2 className="stats-kicker"><Icon size={16} strokeWidth={1.55} aria-hidden />{children}</h2>
      {aside}
    </div>
  );
}

function A({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("stats-heading stats-a mt-3 mb-6 max-w-[36em] text-pretty", className)}>{children}</p>;
}

function Foot({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("stats-foot mt-3 text-[13px] leading-[1.45] text-pretty text-muted-foreground @max-[680px]:leading-normal", className)}>{children}</p>;
}

function Row2({ children }: { children: ReactNode }) {
  return <div className="stats-pair">{children}</div>;
}

function Stack({ children }: { children: ReactNode }) {
  return <div className="stats-flow border-t">{children}</div>;
}

/** A two- or three-option switch in a section's corner. */
function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange(v: T): void; label: string }) {
  return (
    <span className="inline-flex max-w-full flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} className="stats-chip">
          {l}
        </button>
      ))}
    </span>
  );
}

function Kv({ items, className }: { items: { value: ReactNode; label: string; tone?: string }[]; className?: string }) {
  return (
    <div className={cn("grid grid-cols-3 gap-3 @max-[680px]:gap-2", className)}>
      {items.map((it) => (
        <div key={it.label} className="flex min-w-0 flex-col gap-0.5">
          <b className={cn("stats-heading tabular text-[clamp(20px,6cqw,36px)] leading-tight", it.tone)}>{it.value}</b>
          <span className="text-[13px] text-muted-foreground">{it.label}</span>
        </div>
      ))}
    </div>
  );
}

const CONCEPT_DOT: Record<string, string> = { mastered: "bg-good", "in-progress": "bg-highlight", unlocked: "bg-muted-foreground/60", locked: "bg-transparent ring-1 ring-inset ring-muted-foreground/50" };
const CONCEPT_STATE_KEY: Record<string, string> = { mastered: "stats.concepts.state.mastered", "in-progress": "stats.concepts.state.inProgress", unlocked: "stats.concepts.state.unlocked", locked: "stats.concepts.state.locked" };

/** Decks with prerequisites on: each concept, needs first, with how much of it is mastered. */
function Concepts({ deck }: { deck: string }) {
  const { t } = useI18n();
  const [map, setMap] = useState<ConceptMap | null>(null);
  useEffect(() => {
    let alive = true;
    setMap(null);
    api.concepts(deck).then(
      (m) => {
        if (alive) setMap(m);
      },
      () => {
        if (alive) setMap(null);
      },
    );
    return () => {
      alive = false;
    };
  }, [deck]);
  if (!map?.prerequisites || !map.concepts.length) return null;
  const name = (p: string) => (p.split("::").pop() ?? p).replace(/[-_]+/g, " ");
  const done = map.concepts.filter((c) => c.state === "mastered").length;
  return (
    <Section icon={Shapes} q={t("stats.concepts.question")} aside={t("stats.concepts.aside", { done: num(done), total: num(map.concepts.length) })}>
      <ul className="flex flex-col divide-y text-sm">
        {map.concepts.map((c) => {
          const stateLabel = CONCEPT_STATE_KEY[c.state] ? t(CONCEPT_STATE_KEY[c.state]) : c.state;
          return (
            <li key={c.concept} className="flex items-center gap-3 py-3" title={[c.concept, stateLabel, c.missing.length ? t("stats.concepts.needs", { items: c.missing.map(name).join(", ") }) : ""].filter(Boolean).join(" · ")}>
              <span className={cn("size-2 shrink-0 rounded-full", CONCEPT_DOT[c.state])} aria-label={stateLabel} />
              <span className={cn("min-w-0 flex-1 truncate", c.state === "in-progress" ? "text-highlight" : c.state === "locked" ? "text-muted-foreground" : "")} style={{ paddingLeft: `${Math.min(c.depth, 6) * 0.75}rem` }}>
                {name(c.concept)}
              </span>
              <span className="tabular shrink-0 text-muted-foreground">{c.mastered}/{c.cards}</span>
            </li>
          );
        })}
      </ul>
      {(map.cycles.length > 0 || map.danglingNeeds.length > 0) && (
        <p className="mt-3 text-xs text-muted-foreground">
          {map.cycles.length > 0 && t("stats.concepts.cycles", { items: map.cycles.map((c) => c.map(name).join(" ↔ ")).join("; ") })}
          {map.cycles.length > 0 && map.danglingNeeds.length > 0 && " "}
          {map.danglingNeeds.length > 0 && t("stats.concepts.danglingNeeds", { items: map.danglingNeeds.map(name).join(", ") })}
        </p>
      )}
    </Section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="max-w-prose py-6 text-sm leading-relaxed text-muted-foreground">{children}</div>;
}

// ------------------------------------------------------------------ derived numbers

interface DeckRoll {
  deck: string;
  cards: number;
  new: number;
  learning: number;
  young: number;
  mature: number;
  seen: number;
  recall: number | null;
  due: number;
  scripted: number;
}

/** Add each deck's own rows up into the deck itself plus everything under it. */
function rollUp(rows: StatsDeck[], name: string): DeckRoll {
  const out: DeckRoll = { deck: name, cards: 0, new: 0, learning: 0, young: 0, mature: 0, seen: 0, recall: null, due: 0, scripted: 0 };
  let rs = 0;
  for (const r of rows) {
    if (r.deck !== name && !r.deck.startsWith(name + "::")) continue;
    out.cards += r.cards;
    out.new += r.new;
    out.learning += r.learning;
    out.young += r.review - r.mature;
    out.mature += r.mature;
    out.seen += r.seen;
    out.due += r.due;
    out.scripted += r.scripted;
    if (r.recall != null) rs += r.recall * r.seen;
  }
  out.recall = out.seen ? rs / out.seen : null;
  return out;
}

function derive(s: Stats) {
  const act = (d: { reviews: number; runs?: number }) => d.reviews + (d.runs ?? 0);
  const totalReviews = s.days.reduce((a, d) => a + d.reviews, 0);
  const totalAnswers = s.days.reduce((a, d) => a + act(d), 0);
  const totalMs = s.days.reduce((a, d) => a + d.ms, 0);
  const activeDays = s.days.filter((d) => act(d) > 0).length;
  const target = s.desiredRetention ?? 0.9;
  // Seconds per answer: today's pace once there are enough answers today, else the window's, else a guess.
  const perAnswer = s.today.reviews >= 10 && s.today.ms ? s.today.ms / s.today.reviews : totalAnswers >= 20 && totalMs ? totalMs / totalAnswers : 10_000;
  const minutes = (n: number) => Math.max(1, Math.round((n * perAnswer) / 60000));
  const byDay = new Map(s.days.map((d) => [d.day, d]));
  const end = parseDay(s.today.day);
  const back = (n: number) => {
    const d = new Date(end);
    d.setDate(d.getDate() - n);
    return dayKey(d);
  };
  const weekMs = Array.from({ length: 7 }, (_, i) => byDay.get(back(i))?.ms ?? 0).reduce((a, b) => a + b, 0);
  const hours = s.hours;
  const hourTotal = hours.reduce((a, h) => a + h.reviews, 0);
  const LATE = [21, 22, 23, 0, 1];
  const lateShare = hourTotal ? LATE.reduce((a, h) => a + hours[h].reviews, 0) / hourTotal : 0;
  const busiest = hours.reduce((a, b) => (b.reviews > a.reviews ? b : a), hours[0]);
  const totalRated = hours.reduce((a, h) => a + h.rated, 0);
  const eligible = totalRated >= 40 ? hours.filter((h) => h.rated >= Math.max(10, totalRated * 0.05)) : [];
  const sharpest = eligible.length ? eligible.reduce((a, b) => (b.passed / b.rated > a.passed / a.rated ? b : a)) : null;
  const rows = s.decks ?? [];
  return { act, totalReviews, totalAnswers, totalMs, activeDays, target, minutes, byDay, back, weekMs, hourTotal, lateShare, LATE, busiest, sharpest, rows };
}
type D = ReturnType<typeof derive>;

// ------------------------------------------------------------------ the page

type StatsTab = "overview" | "memory" | "drills" | "activity";

function Body({ stats: s, deck, canStudy, phoneRange }: { stats: Stats; deck?: string; canStudy: boolean; phoneRange: PhoneStatsRange }) {
  const phone = usePhone();
  const d = useMemo(() => derive(s), [s]);
  const kind = s.scheduler ? (s.schedulers.find((x) => x.id === s.scheduler)?.kind ?? (s.scheduler === "fsrs" ? "fsrs" : null)) : null;
  if (kind === "rated") return <RatedBody stats={s} d={d} deck={deck!} summary={s.schedulers[0]} />;
  if (s.scheduler && s.scheduler !== "fsrs") return <DrillBody stats={s} d={d} deck={deck!} />;
  if (phone) return <PhoneStatsBody stats={s} d={d} deck={deck} phoneRange={phoneRange} />;
  return <FsrsBody stats={s} d={d} deck={deck} canStudy={canStudy} />;
}

function EmptyState({ hasCards, paused, studyDeck, onMake }: { hasCards: boolean; paused: boolean; studyDeck?: string; onMake(): void }) {
  const { t } = useI18n();
  const deckId = useId();
  return (
    <section className="collection-empty" data-stats-empty>
      <h2>{t(paused ? "stats.empty.paused" : hasCards ? "stats.empty.firstReview" : "stats.empty.heading")}</h2>
      {!paused && <p>{t(hasCards ? "stats.empty.firstReviewBody" : "stats.empty.body")}</p>}
      <div className="collection-empty-actions">
        {!hasCards && <Button onClick={onMake}><Plus aria-hidden />{t("deckEntry.make")}</Button>}
        {studyDeck ? (
          <Button onClick={() => navigate(studyUrl(studyDeck))} aria-describedby={deckId}><Play aria-hidden />{t("stats.empty.studyNow")}</Button>
        ) : (
          <Button variant={hasCards ? "default" : "outline"} onClick={() => navigate("/?library=1")}>{t("stats.empty.openDecks")}</Button>
        )}
      </div>
      {studyDeck && <p id={deckId} dir="auto">{studyDeck}</p>}
    </section>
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

function PhoneStatsBody({ stats: s, d, deck, phoneRange }: { stats: Stats; d: D; deck?: string; phoneRange: PhoneStatsRange }) {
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
        <span>{t("stats.phone.averagePerDay", { n: num(Math.round(chart.avgPerDay)) })}</span>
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
          const share = maturityTotal > 0 ? Math.round((seg.count / maturityTotal) * 100) : 0;
          return (
            <span key={seg.key} className="pdr-maturity-legend-item">
              <i style={{ background: seg.color }} aria-hidden="true" />
              <span>{seg.label}</span>
              <b>{pct(share / 100)}</b>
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

function FsrsBody({ stats: s, d, deck, canStudy }: { stats: Stats; d: D; deck?: string; canStudy: boolean }) {
  const { t, locale } = useI18n();
  const phone = useNarrow();
  const [tab, setTab] = useState<StatsTab>("overview");
  const [drillIdx, setDrillIdx] = useState(0);

  useEffect(() => {
    setTab("overview");
    setDrillIdx(0);
  }, [deck]);

  const others = s.schedulers.filter((x) => x.kind !== "fsrs");
  const studied = s.cards.total - s.cards.new;
  const early = studied > 0 && d.activeDays < 4;
  const weak = weakDecks(s, d, deck);
  const due = s.forecast[0]?.due ?? 0;
  const done = s.today.reviews;
  const tomorrow = s.forecast[1]?.due ?? 0;
  const canLearn = s.cards.new > 0;
  const target = d.target;
  const recall = s.recall ?? 0;
  const under = Math.round((target - recall) * 100);
  const tr = s.trueRetention;
  const hasDrills = s.practice.length > 0;

  const tabs: { id: StatsTab; label: string }[] = [
    { id: "overview", label: t("decks.detail.tabOverview") },
    { id: "memory", label: t("editor.item.tabMemory") },
    ...(hasDrills ? [{ id: "drills" as const, label: locale === "en" ? "Drills" : t("stats.action.practice") }] : []),
    ...(!deck ? [{ id: "activity" as const, label: t("settings.privacy.activity.title") }] : []),
  ];
  const activeTab = tabs.some((item) => item.id === tab) ? tab : "overview";
  const activeDrill = s.practice[Math.min(drillIdx, Math.max(0, s.practice.length - 1))];

  const todayIdx = (parseDay(s.today.day).getDay() + 6) % 7;
  const daysThisWeek = Array.from({ length: 7 }, (_, i) => {
    const k = i <= todayIdx ? d.back(todayIdx - i) : null;
    const e = k ? d.byDay.get(k) : undefined;
    return !!e && d.act(e) > 0;
  }).filter(Boolean).length;

  const left = d.minutes(due);
  const heatWeeks = phone ? 12 : 18;
  const tomorrowNote = tomorrow > 0 && (
    <span>
      {t("stats.today.tomorrow")}: {rich(t("stats.today.tomorrowCards", { count: tomorrow, n: num(tomorrow), duration: fmtDuration(d.minutes(tomorrow) * 60000) }))}
    </span>
  );

  return (
    <div>
      <div role="tablist" aria-label={t("stats.title")} className="stats-tabs">
        {tabs.map((item, i) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={activeTab === item.id}
            tabIndex={activeTab === item.id ? 0 : -1}
            onClick={() => setTab(item.id)}
            onKeyDown={(e) => {
              const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
              if (next == null) return;
              e.preventDefault();
              const index = (next + tabs.length) % tabs.length;
              setTab(tabs[index].id);
              e.currentTarget.parentElement?.querySelectorAll("button")[index].focus();
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      {activeTab === "overview" && (
        <div key="tab-overview" className="stats-flow">
          <section className="stats-pair items-center">
            <div>
              <Q icon={Target}>{locale === "en" ? "Readiness" : t("stats.memory.question")}</Q>
              <button type="button" className="stats-readout" onClick={() => setTab("memory")}>
                <span>{studied ? pct(recall) : "—"}</span>
                <em>{t("editor.browse.col.recall")}</em>
              </button>
              {studied > 0 && (
                <>
                  <p className="mb-5 text-[17px] leading-snug tracking-[-.02em]">
                    {under > 0
                      ? rich(t("stats.memory.belowTarget", { target: num(target * 100), n: num(under), count: under }), { warn: (c) => <span className="text-[var(--stats-accent)]">{c}</span> })
                      : under < 0 ? t("stats.memory.aboveTarget", { target: num(target * 100) }) : t("stats.chart.target") + " · " + pct(target)}
                  </p>
                  <Gauge value={recall} target={target} />
                </>
              )}
              <div className="stats-today-action mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] leading-normal text-muted-foreground">
                {canStudy && (due > 0 || canLearn) ? (
                  <button type="button" className="stats-cta" onClick={() => navigate(studyUrl(deck))}>
                    <Play className="size-[15px] fill-current" />
                    {due ? t("stats.action.reviewCount", { n: num(due) }) : t("stats.today.learnNewCards")}
                  </button>
                ) : studied > 0 && <span className="font-medium text-foreground">{done ? t("stats.today.allDone") : t("stats.today.nothingWaiting")}</span>}
                {canStudy && due > 0 ? (
                  <span className="max-w-[18em] flex-1 basis-40 text-pretty">
                    {left < 60 ? t("stats.today.leftMinutes", { count: left, n: num(left) }) : t("stats.today.leftDuration", { duration: fmtDuration(left * 60000) })}
                  </span>
                ) : tomorrowNote}
              </div>
            </div>
            <div className="stats-vitals">
              <div title={t("stats.today.progressAria", { done: num(done), total: num(done + due) })}>
                <span>{t("editor.memory.dueToday")}</span>
                {(s.overdue > 0 || done > 0) && <small>{s.overdue > 0 ? `${num(s.overdue)} ${t("decks.agenda.groupOverdue").toLocaleLowerCase(locale)}` : `${num(done)} ${t("stats.today.doneToday")}`}</small>}
                <strong>{num(due)}</strong>
              </div>
              <div>
                <span>{locale === "en" ? "Streak" : t("stats.habits.dayStreak", { count: s.streak })}</span>
                <small>{t("stats.habits.bestStreak", { n: num(s.bestStreak) })}</small>
                <strong>{t("stats.count.days", { count: s.streak, n: num(s.streak) })}</strong>
              </div>
              <button type="button" disabled={!!deck} onClick={() => setTab("activity")}>
                <span>{t("stats.habits.thisWeekAria")}</span>
                <strong>{d.weekMs ? fmtDuration(d.weekMs) : t("stats.duration.zeroMin")}</strong>
              </button>
            </div>
          </section>

          {deck && <Skills deck={deck} />}
          {deck && <Concepts deck={deck} />}

          {/* Consistency + Forecast balanced 2-column desktop pair */}
          <Row2>
            <Section
              icon={CalendarDays}
              q={locale === "en" ? "Consistency" : t("stats.habits.question")}
              aside={<span className="tabular text-[12.5px] font-medium text-muted-foreground">{num(daysThisWeek)} / {num(7)} · {t("stats.habits.thisWeekAria")}</span>}
            >
              <div className="mt-3.5 mb-5 flex w-full justify-center">
                <WeekRow stats={s} d={d} />
              </div>
              {d.totalAnswers ? (
                <div className="mx-auto w-full max-w-[560px]">
                  <Heatmap days={s.days} weeks={heatWeeks} today={s.today.day} phone={phone} />
                </div>
              ) : (
                <Empty>{t("stats.habits.heatmapEmpty", { count: heatWeeks, n: num(heatWeeks) })}</Empty>
              )}
            </Section>

            <ForecastSection stats={s} d={d} deck={deck} compact={!phone} />
          </Row2>

          <WeakSection stats={s} d={d} deck={deck} weak={weak} early={early} />
        </div>
      )}

      {activeTab === "memory" && (
        <div key="tab-memory" className="stats-flow">
          <div className={cn(s.curve.length > 0 && "stats-memory")}>
            <Section icon={Target} q={t("stats.memory.question")} aside={early && t("stats.memory.earlyEstimate")}>
              {studied > 0 ? (
                <>
                  <A>{rich(t(early ? "stats.memory.rememberEarly" : "stats.memory.remember", { pct: pct(recall) }))}</A>
                  <Gauge value={recall} target={target} />
                  <Foot>
                    {early
                      ? t("stats.memory.footEarly", {
                          cards: t("stats.count.cards", { count: studied, n: num(studied) }),
                          days: t("stats.count.days", { count: d.activeDays, n: num(d.activeDays) }),
                        })
                      : tr.reviewed
                        ? rich(t("stats.memory.footTrueRetention", { rate: pct(tr.rate), passed: num(tr.passed), reviewed: num(tr.reviewed) }))
                        : t("stats.memory.footNoReviews")}
                  </Foot>
                </>
              ) : <Empty>{t("stats.memory.footNoReviews")}</Empty>}
            </Section>
            {s.curve.length > 0 && (early ? (
              <Section icon={TrendingDown} q={t("stats.curve.question")}>
                <Empty>{t("stats.curve.early", { date: fmtDay(d.back(-(7 - d.activeDays))) })}</Empty>
              </Section>
            ) : (
              <Section icon={TrendingDown} className="stats-stage" q={t("stats.curve.question")}>
                <ForgettingCurve curve={s.curve} target={target} />
                <Foot className="border-t pt-4">{stopSentence(s, target)}</Foot>
              </Section>
            ))}
          </div>

          <Row2>
            <LibrarySection stats={s} deck={deck} others={others} />
            <AnswersSection stats={s} d={d} />
          </Row2>

          {studied > 0 && <StrengthSection stats={s} deck={deck} />}
          {!deck && <DecksSection stats={s} d={d} />}
          {others.length > 0 && <Schedulers list={s.schedulers} />}
        </div>
      )}

      {activeTab === "drills" && hasDrills && (
        <div key="tab-drills" className="stats-flow">
          {s.practice.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {s.practice.map((p, idx) => (
                <button
                  key={p.cardId}
                  type="button"
                  onClick={() => setDrillIdx(idx)}
                  aria-pressed={idx === drillIdx}
                  className="stats-chip max-w-full"
                >
                  {shortName(p.deck)}
                </button>
              ))}
            </div>
          )}
          {activeDrill && <PracticePanel key={activeDrill.cardId} card={activeDrill} />}
        </div>
      )}

      {activeTab === "activity" && !deck && (
        <div key="tab-activity" className="stats-flow" data-activity-stats>
          {d.totalAnswers > 0 && (
            <div className="stats-pair stats-time">
              <HoursSection stats={s} d={d} />
              <Section
                icon={Timer}
                q={t("stats.time.question")}
                a={rich(
                  d.totalMs - d.weekMs < 60000
                    ? t("stats.time.answerWeekOnly", { week: fmtDuration(d.weekMs) })
                    : t("stats.time.answer", { week: fmtDuration(d.weekMs), total: fmtDuration(d.totalMs), count: weeksOf(s), n: num(weeksOf(s)) }),
                )}
              >
                <DayBars stats={s} d={d} />
                <Foot>{t("stats.time.foot")}</Foot>
              </Section>
            </div>
          )}
          <ActivityStats />
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ habits

function habitSentence(s: Stats, d: D): ReactNode {
  const at = d.hourTotal ? <> {rich(t("stats.habits.busiestHour", { hour: hourName(d.busiest.hour) }))}</> : null;
  if (s.streak) return <>{rich(t("stats.habits.streak", { count: s.streak, n: num(s.streak) }))}{at}</>;
  if (s.bestStreak) return rich(t("stats.habits.noStreakWithBest", { count: s.bestStreak, n: num(s.bestStreak) }));
  return t("stats.habits.noStreakYet");
}

/** This week, Monday first: a check for each study day, today ringed. */
function WeekRow({ stats: s, d }: { stats: Stats; d: D }) {
  const { t } = useI18n();
  const todayIdx = (parseDay(s.today.day).getDay() + 6) % 7;
  const weekdayLetters = Array.from({ length: 7 }, (_, i) => fmtDate(new Date(2024, 0, 1 + i), { weekday: "narrow" }));
  return (
    <div className="grid w-full grid-cols-7 gap-2" aria-label={t("stats.habits.thisWeekAria")}>
      {weekdayLetters.map((l, i) => {
        const k = i <= todayIdx ? d.back(todayIdx - i) : null;
        const e = k ? d.byDay.get(k) : undefined;
        const on = !!e && d.act(e) > 0;
        const today = i === todayIdx;
        return (
          <div key={i} className="flex flex-col items-center gap-2" title={k ? fmtDay(k) : undefined}>
            <span className={cn("grid h-8 w-full place-items-center rounded-[10px]", on ? "stats-week-on bg-primary text-primary-foreground" : "bg-[var(--stats-track)]", today && "ring-1 ring-primary ring-offset-2 ring-offset-background")}>
              {on && <Check className="size-4" strokeWidth={2} />}
            </span>
            <small className={cn("text-xs", today || on ? "text-foreground" : "text-muted-foreground")}>{l}</small>
          </div>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ forecast

function ForecastSection({ stats: s, deck, compact }: { stats: Stats; d?: D; deck?: string; compact?: boolean }) {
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

function stopSentence(s: Stats, target: number): ReactNode {
  const at30 = s.curve.find((p) => p.days === 30)?.recall ?? s.curve[s.curve.length - 1].recall;
  const cross = crossing(s.curve, target);
  if (cross === 0) return rich(t("stats.curve.alreadyUnder", { pct: pct(at30) }));
  if (cross == null) return t("stats.curve.stayAbove", { span: spanWord(s.curve[s.curve.length - 1].days), target: Math.round(target * 100) });
  return rich(t("stats.curve.dropUnder", { target: Math.round(target * 100), span: spanWord(cross), pct: pct(at30) }));
}

// ------------------------------------------------------------------ weak spots

/** The decks with their own studied cards, weakest first: the subdecks of the scope, or every deck. */
function weakDecks(s: Stats, d: D, deck?: string) {
  const rows = d.rows.filter((r) => r.seen >= 3 && r.recall != null && r.deck !== deck);
  // A scope with no subdecks has only itself: weak spots go by tag then.
  return rows.map((r) => rollUp(d.rows, r.deck)).filter((r) => r.recall != null).sort((a, b) => a.recall! - b.recall! || b.seen - a.seen);
}

function WeakSection({ stats: s, d, deck, weak, early }: { stats: Stats; d: D; deck?: string; weak: DeckRoll[]; early: boolean }) {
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
function WeakTags({ stats: s, target, deck, aside }: { stats: Stats; target: number; deck?: string; aside?: ReactNode }) {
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

function HoursSection({ stats: s, d, q }: { stats: Stats; d: D; q?: string }) {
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

function DayBars({ stats: s, d }: { stats: Stats; d: D }) {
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

function statesParts(x: { new: number; learning: number; young: number; mature: number }, browse?: (q: string) => void): Part[] {
  return [
    { key: "new", label: t("stats.state.new"), value: x.new, color: "var(--new)", hint: t("stats.state.newHint"), onPick: browse && (() => browse("is:new")) },
    { key: "learning", label: t("stats.state.learning"), value: x.learning, color: "var(--learn)", hint: t("stats.state.learningHint"), onPick: browse && (() => browse("is:learning")) },
    { key: "young", label: t("stats.state.young"), value: x.young, color: "color-mix(in oklab, var(--highlight) 55%, var(--card))", hint: t("stats.state.youngHint"), onPick: browse && (() => browse("is:review prop:stability<21")) },
    { key: "mature", label: t("stats.state.mature"), value: x.mature, color: "var(--highlight)", hint: t("stats.state.matureHint"), onPick: browse && (() => browse("is:review prop:stability>=21")) },
  ];
}

function LibrarySection({ stats: s, deck, others }: { stats: Stats; deck?: string; others: StatsScheduler[] }) {
  const { t } = useI18n();
  const scope = deck ? `deck:"${deck}" ` : "";
  const parts = statesParts({ new: s.cards.new, learning: s.cards.learning, young: s.cards.review - s.cards.mature, mature: s.cards.mature }, (q) => navigate(`/browse?q=${encodeURIComponent(scope + q)}`));
  const scripted = others.reduce((a, x) => a + x.cards, 0);
  return (
    <Section icon={Library} q={t("stats.library.question")} a={rich(t("stats.library.answer", { newCount: num(s.cards.new), count: s.cards.total, total: num(s.cards.total) }))}>
      <StackBar big parts={parts} label={t("stats.library.chartAria")} />
      <Keys parts={parts} />
      <Foot>
        {t("stats.library.foot")}
        {scripted > 0 && <> {t("stats.library.footScripted", { count: scripted, n: num(scripted) })}</>}
      </Foot>
    </Section>
  );
}

function AnswersSection({ stats: s }: { stats: Stats; d?: D }) {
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

function StrengthSection({ stats: s, deck }: { stats: Stats; deck?: string }) {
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

function DecksSection({ stats: s, d }: { stats: Stats; d: D }) {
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

/** Cards on schedulers other than FSRS, one row each: they have no memory model, so they're counted apart. */
function Schedulers({ list }: { list: StatsScheduler[] }) {
  const { t } = useI18n();
  const max = Math.max(1, ...list.map((x) => x.cards));
  const word = { fsrs: t("stats.schedulers.kind.fsrs"), rated: t("stats.schedulers.kind.rated"), drill: t("stats.schedulers.kind.drill") } as const;
  return (
    <Section icon={CalendarDays} q={t("stats.schedulers.question")} a={t("stats.schedulers.answer", { count: list.length, n: num(list.length) })}>
      <div className="flex flex-col">
        {list.map((x) => {
          const go = () => (x.decks.length === 1 ? navigate(`/stats?deck=${encodeURIComponent(x.decks[0])}`) : undefined);
          const status = x.kind === "drill" ? (x.due ? t("stats.schedulers.readyCount", { n: num(x.due) }) : t("stats.schedulers.noneReady")) : t("stats.schedulers.dueCount", { n: num(x.due) });
          const extra = x.kind === "drill" ? (x.answers ? t("stats.count.runs", { count: x.answers, n: num(x.answers) }) : "") : x.passRate != null ? t("stats.schedulers.passRate", { pct: pct(x.passRate) }) : "";
          return (
            <button key={x.id} type="button" onClick={go} disabled={x.decks.length !== 1} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-t py-3 text-left first:border-t-0 first:pt-0 enabled:hover:opacity-80 @min-[560px]:grid-cols-[13rem_minmax(0,1fr)_auto]">
              <div className="col-span-2 min-w-0 @min-[560px]:col-span-1">
                <div className="truncate text-sm font-medium">{x.name}</div>
                <div className="truncate text-[12px] text-muted-foreground" title={x.decks.join(", ")}>
                  {word[x.kind]} · {x.decks.length === 1 ? shortName(x.decks[0]) : t("stats.count.decks", { count: x.decks.length, n: num(x.decks.length) })}
                </div>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-[var(--stats-track)]">
                <div className="h-full rounded-full" style={{ width: `${Math.max(2, (x.cards / max) * 100)}%`, background: x.kind === "fsrs" ? "var(--highlight)" : "var(--stats-ink-bar)" }} />
              </div>
              <div className="tabular grid grid-cols-[minmax(4.5rem,max-content)_minmax(4rem,max-content)_minmax(4.5rem,max-content)] items-baseline gap-x-2 text-right text-xs whitespace-nowrap text-muted-foreground">
                <span>{rich(t("stats.schedulers.cardCount", { count: x.cards, n: num(x.cards) }), { n: (c) => <span className="text-sm text-foreground">{c}</span> })}</span>
                <span>{status}</span>
                <span>{extra}</span>
              </div>
            </button>
          );
        })}
      </div>
    </Section>
  );
}

/** Adaptive decks: what the deck estimates about each skill. Computed from the graded history. */
function Skills({ deck }: { deck: string }) {
  const { t } = useI18n();
  const [summary, setSummary] = useState<LearnerSummary | null>(null);
  useEffect(() => {
    let alive = true;
    setSummary(null);
    api.skills(deck).then(
      (s) => {
        if (alive) setSummary(s);
      },
      () => {
        if (alive) setSummary(null);
      },
    );
    return () => {
      alive = false;
    };
  }, [deck]);
  if (!summary?.adaptive) return null;
  const p = (x: number | null) => (x == null ? "–" : fmtFixedPercent(x, 0));
  return (
    <Section
      icon={Target} q={t("stats.skills.question")}
      a={
        summary.pace
          ? rich(t("stats.skills.paceAnswer", { count: summary.pace.value, n: num(summary.pace.value), reason: summary.pace.reason }))
          : t("stats.skills.targetAnswer", { pct: p(summary.settings.targetSuccess) })
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm [&_td]:py-3 [&_th]:pr-3">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="pb-2 font-medium">{t("stats.skills.col.skill")}</th>
              <th className="pb-2 font-medium">{t("stats.skills.col.answers")}</th>
              <th className="pb-2 font-medium" title={t("stats.skills.col.recentlyRightTip")}>{t("stats.skills.col.recentlyRight")}</th>
              <th className="pb-2 font-medium" title={t("stats.skills.col.typicalCardTip")}>{t("stats.skills.col.typicalCard")}</th>
              {summary.settings.levels.length > 0 && <th className="pb-2 font-medium">{t("stats.skills.col.level")}</th>}
              <th className="pb-2 font-medium">{t("stats.skills.col.placement")}</th>
            </tr>
          </thead>
          <tbody className="tabular">
            {summary.skills.map((x) => (
              <tr key={x.skill} className="border-t">
                <td className="py-2 font-medium">{x.skill}</td>
                <td className="py-2">{x.answers}</td>
                <td className="py-2">{p(x.success)}</td>
                <td className="py-2">{p(x.typical)}</td>
                {summary.settings.levels.length > 0 && (
                  <td className="py-2">
                    {x.level
                      ? [
                          x.level.tag.split("::").pop(),
                          t("stats.skills.levelStable", { pct: p(x.level.progress) }),
                          x.level.nextOpen ? t("stats.skills.levelNextOpen") : "",
                          x.level.done ? t("stats.skills.levelDone") : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")
                      : "–"}
                  </td>
                )}
                <td
                  className="py-2 text-muted-foreground"
                  title={
                    x.placement?.checks.done
                      ? t("stats.skills.placementChecksTip", {
                          passed: num(x.placement.checks.passed),
                          count: x.placement.checks.done,
                          total: num(x.placement.checks.done),
                        })
                      : undefined
                  }
                >
                  {x.placement
                    ? x.placement.revised && !x.placement.done
                      ? t("stats.skills.placementRevisedInProgress", { frontier: x.placement.frontier })
                      : x.placement.revised
                        ? t("stats.skills.placementRevised", { frontier: x.placement.frontier })
                        : !x.placement.done
                          ? t("stats.skills.placementInProgress", { frontier: x.placement.frontier })
                          : x.placement.frontier
                    : "–"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

// ------------------------------------------------------------------ measured cards (drills)

/** One measured card: pick a metric, see every run, the average of the last five and the best. */
function PracticePanel({ card, q }: { card: PracticeCard; q?: string }) {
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

function DrillBody({ stats: s, d, deck }: { stats: Stats; d: D; deck: string }) {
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

function RatedBody({ stats: s, d, deck, summary }: { stats: Stats; d: D; deck: string; summary: StatsScheduler }) {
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

// ------------------------------------------------------------------ activity (Settings → Privacy → Activity)

const ACT_ICON: Record<ActivityKind, typeof FileText> = { page: FileText, file: FileCode, pdf: BookOpen, canvas: Shapes, kanban: SquareKanban, database: Database, web: Globe, chat: MessageCircle, screen: Library };
const ACT_KIND_KEY: Record<ActivityKind, string> = {
  page: "stats.activity.kind.page",
  file: "stats.activity.kind.file",
  pdf: "stats.activity.kind.pdf",
  canvas: "stats.activity.kind.canvas",
  database: "notes.kind.database",
  kanban: "stats.activity.kind.kanban",
  web: "stats.activity.kind.web",
  chat: "stats.activity.kind.chat",
  screen: "stats.activity.kind.screen",
};
/** Time, grouped the way a person thinks of it: writing places, reading places, the chat, studying, the rest. */
const ACT_GROUPS: { key: string; labelKey: string; color: string; kinds?: ActivityKind[]; screens?: string[] }[] = [
  { key: "pages", labelKey: "stats.activity.group.pages", color: "var(--highlight)", kinds: ["page"] },
  { key: "files", labelKey: "stats.activity.group.files", color: "var(--new)", kinds: ["file", "pdf", "web"] },
  { key: "boards", labelKey: "stats.activity.group.boards", color: "var(--hard)", kinds: ["canvas", "kanban", "database"] },
  { key: "ask", labelKey: "stats.activity.group.ask", color: "var(--learn)", kinds: ["chat"] },
  { key: "study", labelKey: "stats.activity.group.study", color: "color-mix(in oklab, var(--highlight) 50%, var(--card))", screens: ["study", "watch"] },
  { key: "rest", labelKey: "stats.activity.group.rest", color: "var(--stats-ink-bar)", screens: [] },
];

function actParts(a: ActivitySummary): Part[] {
  const sums = new Map(ACT_GROUPS.map((g) => [g.key, 0]));
  for (const k of a.kinds) if (k.kind !== "screen") {
    const g = ACT_GROUPS.find((x) => x.kinds?.includes(k.kind)) ?? ACT_GROUPS.at(-1)!;
    sums.set(g.key, sums.get(g.key)! + k.ms);
  }
  for (const s of a.screens) {
    const g = ACT_GROUPS.find((x) => x.screens?.includes(s.screen)) ?? ACT_GROUPS.at(-1)!;
    sums.set(g.key, sums.get(g.key)! + s.ms);
  }
  return ACT_GROUPS.map((g) => ({ key: g.key, label: t(g.labelKey), value: sums.get(g.key)!, color: g.color, hint: fmtDuration(sums.get(g.key)!) }));
}

const actWhen = (iso: string, today: string) => {
  const d = dayKey(new Date(iso));
  if (d === today) return t("stats.day.todayLower");
  const y = parseDay(today);
  y.setDate(y.getDate() - 1);
  return d === dayKey(y) ? t("stats.day.yesterdayLower") : fmtDay(d, { month: "short", day: "numeric" });
};

const openActivity = (t: ActivitySummary["top"][number]) => navigate(`/notes?id=${encodeURIComponent(t.kind === "chat" ? `chat:${t.ref}` : t.ref)}`);

/** Your own time and writing in the app, when Activity is on (or was). Nothing shows for the deck pages. */
function ActivityStats({ onlyRecorded = false }: { onlyRecorded?: boolean }) {
  const { t } = useI18n();
  // Before the first review, show recorded activity but no setup prompt. Start with
  // the longest available range so a quiet month doesn't hide earlier writing.
  const [range, setRange] = useState(onlyRecorded ? 90 : 30);
  const [a, setA] = useState<ActivitySummary | null>(null);
  const [all, setAll] = useState(false);
  const narrow = useNarrow();
  useEffect(() => {
    let live = true;
    api.activitySummary(range).then((r) => live && setA(r), () => live && setA(null));
    return () => void (live = false);
  }, [range]);
  if (!a) return null;
  const any = a.totals.ms > 0 || a.totals.typed > 0 || a.totals.pasted > 0 || a.totals.deleted > 0;
  if (onlyRecorded && !any && a.days.length === 90) return null;
  if (!onlyRecorded && !a.on && !any) return <ActivityInvite />;

  const days = a.days;
  const n = days.length;
  const todayRow = days[n - 1];
  const parts = actParts(a);
  const biggest = [...parts].sort((x, y) => y.value - x.value)[0];
  const places = a.top.filter((item) => item.ms > 0 || item.typed > 0);
  const shown = all ? places : places.slice(0, 8);
  const lab = (i: number) => (i === n - 1 ? t("stats.day.todayLower") : n <= 7 ? fmtDay(days[i].day, { weekday: "short" }) : (n - 1 - i) % (n > 30 ? 14 : 7) === 0 && i > 2 ? fmtDay(days[i].day, { month: "short", day: "numeric" }) : "");
  const wordsDays = days.filter((d) => d.words > 0).length;
  const rangeOptions: [number, string][] = narrow
    ? [[7, t("stats.activity.rangeShort.7d")], [30, t("stats.activity.rangeShort.30d")], [90, t("stats.activity.rangeShort.90d")]]
    : [[7, t("stats.activity.range.7d")], [30, t("stats.activity.range.30d")], [90, t("stats.activity.range.90d")]];
  const biggestPlace = biggest.key === "rest" ? t("stats.activity.restOfApp") : biggest.label.toLowerCase();
  return (
    <>
      <Section
        icon={Clock3} q={t("stats.activity.timeQuestion")}
        aside={<span className="block [&>span]:flex-nowrap"><Seg<number> value={range} options={rangeOptions} onChange={setRange} label={t("stats.activity.rangeAria")} /></span>}
        a={
          a.totals.ms === 0 && a.totals.words === 0
            ? a.on
              ? t("stats.activity.timeEmptyOn")
              : t("stats.activity.timeEmptyOff")
            : rich(
                n === 7
                  ? t("stats.activity.timeAnswerWeek", { duration: fmtDuration(a.totals.ms), place: biggestPlace })
                  : t("stats.activity.timeAnswerDays", { duration: fmtDuration(a.totals.ms), count: n, n: num(n), place: biggestPlace }),
              )
        }
      >
        <Kv
          className="mb-[22px] @max-[680px]:mb-4"
          items={[
            { value: fmtDuration(todayRow.ms), label: t("stats.day.todayLower") },
            { value: num(a.totals.words), label: t("stats.activity.wordsWritten") },
            { value: num(places.filter((p) => p.kind !== "chat").length), label: narrow ? t("stats.activity.pagesFilesShort") : t("stats.activity.pagesFilesUsed") },
          ]}
        />
        {a.totals.ms > 0 && (
          <>
            <StackBar parts={parts.filter((p) => p.value > 0)} label={t("stats.activity.stackAria")} />
            <Keys parts={parts.filter((p) => p.value > 0)} show="share" />
            <div className="mt-[22px]">
              <Bars
                label={t("stats.activity.timeChartAria", { count: n, n: num(n) })}
                values={days.map((d) => Math.round(d.ms / 6000) / 10)}
                labels={days.map((_, i) => lab(i))}
                height={130}
                hot={(i) => i === n - 1}
                strong={(i) => i === n - 1}
                tip={(i) => [
                  i === n - 1 ? t("stats.day.today") : fmtDay(days[i].day),
                  days[i].ms ? fmtDuration(days[i].ms) : t("stats.activity.notInEtude"),
                  ...(days[i].words ? [t("stats.activity.wordsWrittenCount", { count: days[i].words, n: num(days[i].words) })] : []),
                ]}
              />
            </div>
          </>
        )}
        {!a.on && <ActivityOffLine />}
      </Section>

      <Row2>
        <Section icon={BookOpen} q={t("stats.activity.workQuestion")} a={places[0] ? rich(t("stats.activity.workTop", { title: places[0].title, duration: fmtDuration(places[0].ms) })) : t("stats.activity.nothingYet")}>
          {places.length > 0 ? (
            <ul className="flex flex-col divide-y" data-activity-top>
              {shown.map((item) => {
                const Icon = ACT_ICON[item.kind] ?? FileText;
                const Tag = item.missing ? "div" : "button";
                return (
                  <li key={`${item.kind}:${item.ref}`}>
                    <Tag {...(item.missing ? {} : { type: "button" as const, onClick: () => openActivity(item) })} className={cn("flex w-full items-center gap-3 py-3 text-left transition-colors", !item.missing && "hover:text-[var(--stats-accent)]")}>
                      <i className="shrink-0 text-muted-foreground"><Icon className="size-4" /></i>
                      <span className="min-w-0 flex-1">
                        <span className={cn("block truncate text-[14.5px] font-medium", item.missing && "line-through decoration-1")}>{item.title}</span>
                        <span className="block truncate text-[12.5px]">
                          {[t(ACT_KIND_KEY[item.kind]), item.path && item.path !== item.title ? item.path : "", actWhen(item.last, a.today), item.missing ? t("stats.activity.gone") : ""].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <b className="tabular block text-[14.5px] font-medium">{fmtDuration(item.ms)}</b>
                        {item.words > 0 && <span className="tabular block text-[12.5px]">{t("stats.count.words", { count: item.words, n: num(item.words) })}</span>}
                      </span>
                    </Tag>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty>{t("stats.activity.workEmpty")}</Empty>
          )}
          {places.length > 8 && (
            <Action variant="ghost" className="mt-1.5" onClick={() => setAll(!all)}>
              {all ? t("stats.action.showFewer") : t("stats.action.showAll", { n: num(places.length) })}
            </Action>
          )}
        </Section>

        <Section
          icon={FileText} q={t("stats.activity.writeQuestion")}
          a={
            a.totals.words
              ? rich(
                  n === 7
                    ? todayRow.words
                      ? t("stats.activity.writeWeekToday", { count: a.totals.words, n: num(a.totals.words), today: num(todayRow.words) })
                      : t("stats.activity.writeWeek", { count: a.totals.words, n: num(a.totals.words) })
                    : todayRow.words
                      ? t("stats.activity.writeDaysToday", { count: a.totals.words, n: num(a.totals.words), days: num(n), today: num(todayRow.words) })
                      : t("stats.activity.writeDays", { count: a.totals.words, n: num(a.totals.words), days: num(n) }),
                )
              : t("stats.activity.noWritingYet")
          }
        >
          {a.totals.words > 0 && <Bars
            label={t("stats.activity.writeChartAria", { count: n, n: num(n) })}
            values={days.map((d) => d.words)}
            labels={days.map((_, i) => lab(i))}
            height={130}
            hot={(i) => i === n - 1}
            strong={(i) => i === n - 1}
            tip={(i) => [
              i === n - 1 ? t("stats.day.today") : fmtDay(days[i].day),
              days[i].words ? t("stats.count.words", { count: days[i].words, n: num(days[i].words) }) : t("stats.activity.noWriting"),
              ...(days[i].typed ? [t("stats.activity.charsTypedCount", { count: days[i].typed, n: num(days[i].typed) })] : []),
            ]}
          />}
          <p className="mt-3 text-[13px] leading-[1.45] text-pretty">
            {a.totals.typed
              ? rich(
                  wordsDays
                    ? t("stats.activity.typingSummaryWithDays", {
                        typed: num(a.totals.typed),
                        pasted: num(a.totals.pasted),
                        deleted: num(a.totals.deleted),
                        count: wordsDays,
                        days: num(wordsDays),
                      })
                    : t("stats.activity.typingSummary", {
                        count: a.totals.typed,
                        typed: num(a.totals.typed),
                        pasted: num(a.totals.pasted),
                        deleted: num(a.totals.deleted),
                      }),
                  { b: (c) => <b className="tabular">{c}</b> },
                )
              : t("stats.activity.typingEmpty")}
          </p>
        </Section>
      </Row2>
    </>
  );
}

function ActivityOffLine() {
  const { t } = useI18n();
  return (
    <p className="mt-4 text-[13px] leading-[1.45]">
      {rich(t("stats.activity.offLine"), {
        link: (c) => (
          <button type="button" className="font-medium underline underline-offset-2" onClick={() => navigate("/settings#privacy")}>
            {c}
          </button>
        ),
      })}
    </p>
  );
}

/** While Activity is off and nothing was kept: one quiet line saying what it would add. */
function ActivityInvite() {
  const { t } = useI18n();
  return (
    <Section icon={Activity} q={t("stats.activity.inviteQuestion")} a={t("stats.activity.inviteAnswer")}>
      <p className="mb-4 max-w-[640px] text-[14px] leading-normal text-pretty">{t("stats.activity.inviteBody")}</p>
      <Action variant="outline" onClick={() => navigate("/settings#privacy")} data-activity-invite>{t("stats.activity.inviteButton")}</Action>
    </Section>
  );
}

// ------------------------------------------------------------------ desktop

const RANGES = { "7d": 7, "30d": 30, "1y": YEAR, all: 3660 } as const;
type RangeKey = keyof typeof RANGES;
const RANGE_KEYS = Object.keys(RANGES) as RangeKey[];
type Answers = { reviews: number; runs?: number };
const answersOf = (d?: Answers) => (d ? d.reviews + (d.runs ?? 0) : 0);

/** Wording the catalogs don't carry yet: other languages show the nearest string they have. */
function useCopy() {
  const { t, locale } = useI18n();
  const copy = (english: string, nearest: string) => (locale === "en" ? english : nearest);
  const rangeName = (r: RangeKey) => r === "7d" ? t("stats.activity.range.7d") : r === "30d" ? t("stats.activity.range.30d")
    : r === "1y" ? copy("1 year", t("editor.time.years", { count: 1, value: num(1) })) : copy("All time", t("decks.common.all"));
  const rangeLabel = (r: RangeKey) => r === "7d" ? t("stats.activity.rangeShort.7d") : r === "30d" ? t("stats.activity.rangeShort.30d")
    : r === "1y" ? copy("1y", t("editor.time.years", { count: 1, value: num(1) })) : t("decks.common.all");
  return { t, copy, rangeName, rangeLabel };
}

/** Ratings, hours and pass rates are counted by the engine over its window, so each range is its own read. */
function useRangeStats(base: Stats, deck: string | undefined, range: RangeKey, onError: (message: string) => void) {
  const [read, setRead] = useState<{ range: RangeKey; stats: Stats }>();
  useEffect(() => {
    if (range === "1y") return;
    let live = true;
    api.stats({ deck }, RANGES[range]).then(
      (stats) => { if (live) setRead({ range, stats }); },
      (e) => { if (live) onError(translateApiError((e as Error).message, (e as { code?: string }).code)); },
    );
    return () => void (live = false);
  }, [deck, range, onError]);
  // The previous range stays on screen, under its own name, until the next one is read.
  return range === "1y" ? { range, stats: base } : read;
}

function DeskRangeBar({ range, onRange }: { range: RangeKey; onRange(r: RangeKey): void }) {
  const { t, rangeName, rangeLabel, copy } = useCopy();
  return (
    <div className="sd-embedded-bar">
      <Pills label={copy("Time range", t("stats.activity.rangeAria"))} value={range} onChange={onRange}
        options={RANGE_KEYS.map((r) => [r, rangeLabel(r), rangeName(r)])} />
    </div>
  );
}

function DeskHeader({ deck, decks, hideScope, range, onRange }: { deck?: string; decks: DeckNode[]; hideScope: boolean; range: RangeKey | null; onRange(r: RangeKey): void }) {
  const { t, rangeName, rangeLabel, copy } = useCopy();
  const live = decks.filter((d) => !d.archived);
  return (
    <header className="sd-head">
      <div className="sd-head-row">
        <PageTitle>{t("stats.title")}</PageTitle>
      </div>
      <div className="sd-subrow">
        <FlashcardsDesktopNav current="stats" />
        <div className="sd-controls">
          {!hideScope && (
            <Select value={deck ?? "__all"} onValueChange={(v) => navigate(v === "__all" ? "/stats" : `/stats?deck=${encodeURIComponent(v)}`, { replace: true })}>
              <ChoiceTrigger aria-label={t("stats.scope.aria")} className="sd-scope">
                {deck && <Cover deck={deck} decks={decks} size={18} />}
                <SelectValue>{deck ? deck.split("::").pop() : t("stats.scope.allDecks")}</SelectValue>
              </ChoiceTrigger>
              <ChoiceContent align="end">
                <SelectItem value="__all">{t("stats.scope.allDecks")}</SelectItem>
                {live.length > 0 && <SelectSeparator />}
                {live.map((d) => (
                  <SelectItem key={d.id} value={d.name}>
                    <span style={{ paddingLeft: d.depth * 14 }}>{d.name.split("::").pop()}</span>
                  </SelectItem>
                ))}
                {deck && !live.some((d) => d.name === deck) && <SelectItem value={deck}>{deck}</SelectItem>}
              </ChoiceContent>
            </Select>
          )}
          {range && (
            <Pills label={copy("Time range", t("stats.activity.rangeAria"))} value={range} onChange={onRange}
              options={RANGE_KEYS.map((r) => [r, rangeLabel(r), rangeName(r)])} />
          )}
        </div>
      </div>
    </header>
  );
}

function Pills<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: (readonly [T, string, string?])[]; onChange(v: T): void }) {
  return (
    <div className="sd-seg" role="group" aria-label={label}>
      {options.map(([v, text, title]) => (
        <button key={v} type="button" aria-pressed={v === value} title={title} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  );
}

/** A deck's own cover or icon; top-level decks fall back to their editorial cover while subdecks stay clean unless the user sets one. */
function Cover({ deck, decks, size, ownOnly = false }: { deck: string; decks: DeckNode[]; size: number; ownOnly?: boolean }) {
  const own = decks.find((d) => d.name === deck);
  const top = ownOnly ? undefined : decks.find((d) => d.name === deck.split("::")[0]);
  const skin = own?.config?.skin ?? top?.config?.skin;
  const icon = [own?.icon, top?.icon].find(hasPicture);
  const fallback = ownOnly ? null : skinUrl(defaultEditorialSkin(deck.split("::")[0]));
  const src = useEtudeSrc(skinUrl(skin) ?? (icon ? null : fallback));
  if (ownOnly && !src && !icon) return null;
  return (
    <span className="sd-cover" style={{ width: size, height: size }} aria-hidden>
      {src ? <img src={src} alt="" draggable={false} /> : icon ? <DeckIcon icon={icon} size={size} /> : null}
    </span>
  );
}

/** The Veil skeleton stands where the figures, the year and the four charts will be. */
function DeskLoading() {
  const bone = (width: number | string, height: number, style?: CSSProperties) => <span className="et-shimmer sd-bone" style={{ width, height, ...style }} />;
  return (
    <div aria-busy>
      <div className="sd-figures">
        {[104, 128, 72, 88].map((w) => <div key={w}>{bone(w, 34, { borderRadius: 10 })}{bone(w + 34, 12)}</div>)}
      </div>
      <div className="sd-band is-loading">
        {bone(92, 16)}
        {bone(280, 12, { marginTop: 12 })}
        <div className="et-shimmer sd-sk-heat" />
      </div>
      <div className="sd-pair">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="et-sk-plate sd-sk-card">
            <div className="flex justify-between">{bone(116, 15)}{bone(72, 12)}</div>
            {bone("62%", 12)}
            <div className="sd-sk-plot">
              {i % 3 === 0 ? [62, 88, 34, 71, 96, 48, 77, 58, 90, 52].map((h, k) => <span key={k} className="et-shimmer" style={{ height: `${h}%` }} />) : bone("100%", 96, { borderRadius: 12, alignSelf: "end" })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function DeskBody({ base, deck, decks, range, onError }: { base: Stats; deck?: string; decks: DeckNode[]; range: RangeKey; onError(message: string): void }) {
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
const copyless = (key: string) => t(key);

function Panel({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="sd-card" aria-label={title}>
      <div className="sd-title"><h2>{title}</h2>{typeof aside === "string" ? <small>{aside}</small> : aside}</div>
      {children}
    </section>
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

/** The days a range averages over. All time starts on the first study day. */
function spanOf(s: Stats, range: RangeKey) {
  if (range !== "all") return RANGES[range];
  const first = s.days.find((x) => answersOf(x) > 0)?.day;
  return first ? Math.max(1, Math.round((parseDay(s.today.day).getTime() - parseDay(first).getTime()) / 86_400_000) + 1) : 1;
}

/** A tooltip above the hovered mark, in the box's own coordinates (panes can be zoomed). */
function useTip() {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ x: number; y: number; lines: ReactNode[]; key: number } | null>(null);
  const show = (el: Element, key: number, lines: ReactNode[]) => {
    if (!box.current) return;
    const zoom = cssZoom(box.current) || 1, a = box.current.getBoundingClientRect(), b = el.getBoundingClientRect();
    setTip({ x: (b.left - a.left + b.width / 2) / zoom, y: (b.top - a.top) / zoom, lines, key });
  };
  return { box, show, hide: () => setTip(null), at: tip?.key ?? -1, node: <ChartTip tip={tip} width={box.current?.clientWidth ?? 300} /> };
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
      <p className="sd-answer">{copy(`You studied on ${pct(share)} of days over the last 52 weeks.`, "") || habitSentence(base, d)}</p>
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

// ------------------------------------------------------------------ desktop charts

interface Bar { key: string; value: number; tick: string; tip: ReactNode[] }

function Plot({ bars, label, hot, average, mark, low, tall, cap }: { bars: Bar[]; label: string; hot?: number; average?: number; mark?: { at: number; label: string } | null; low?: boolean; tall?: boolean; cap?: number }) {
  const tip = useTip();
  const max = Math.max(1, cap ?? 0, ...(cap ? [] : bars.map((b) => b.value)));
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.min(bars.length - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * bars.length)));
    const el = e.currentTarget.children[i]?.firstElementChild;
    if (el && i !== tip.at) tip.show(el, i, bars[i].tip);
  };
  return (
    <div className={cn("sd-plot", low && "is-low", tall && "is-tall")} ref={tip.box}>
      <div className={cn("sd-bars", bars.length > 40 && "is-dense", tip.at >= 0 && "has-hot")} role="img" aria-label={label} onPointerMove={onMove} onPointerLeave={tip.hide}>
        {bars.map((b, i) => (
          <span key={b.key} className={cn(i === hot && "is-key", i === tip.at && "is-hot")}>
            <i className={cn("stats-grow", b.value > max && "is-cut")} style={{ height: b.value ? `${Math.min(100, Math.max(2, (b.value / max) * 100))}%` : 0, transformOrigin: "bottom" }} />
          </span>
        ))}
      </div>
      {average != null && average > 0 && <div className="sd-average" style={{ bottom: `${Math.min(100, (average / max) * 100)}%` }} />}
      {mark && <div className={cn("sd-mark", mark.at > bars.length * 0.7 && "is-flipped")} style={{ left: `${(mark.at / bars.length) * 100}%` }}><span>{mark.label}</span></div>}
      {tip.node}
    </div>
  );
}

function Axis({ marks }: { marks: [number, string][] }) {
  return <div className="sd-axis" aria-hidden>{marks.map(([x, label]) => <span key={x} className={x <= 2 ? "is-start" : x >= 98 ? "is-end" : undefined} style={{ left: `${x}%` }}>{label}</span>)}</div>;
}

const shortDay = (day: string) => fmtDay(day, { month: "short", day: "numeric" });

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

function Split({ parts, label, row }: { parts: Part[]; label: string; row?: boolean }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const share = (v: number) => (total ? pct(v / total) : "—");
  return (
    <>
      <div className={cn("sd-split", !total && "is-empty")} role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${share(p.value)}`).join(", ")}`}>
        {parts.filter((p) => p.value > 0).map((p) => <i key={p.key} style={{ flexGrow: p.value, background: p.color }} />)}
      </div>
      <div className={cn("sd-keys", row && "is-row")}>
        {parts.map((p) => {
          const Tag = p.onPick ? "button" : "span";
          return (
            <Tag key={p.key} {...(p.onPick ? { type: "button" as const, onClick: p.onPick } : {})} title={[num(p.value), p.hint].filter(Boolean).join(" · ")}>
              <i style={{ background: p.color }} />{p.label}<b>{share(p.value)}</b>
            </Tag>
          );
        })}
      </div>
    </>
  );
}

const MATURITY_INK: Record<string, string> = { mature: "var(--sd-ink)", young: "color-mix(in oklab, var(--sd-ink) 52%, var(--sd-matte))", learning: "var(--learn)", new: "var(--new)" };
const ratingParts = (r: Stats["ratings"]): Part[] => (["again", "hard", "good", "easy"] as const).map((key) => ({ key, label: t(`stats.rating.${key}`), value: r[key], color: `var(--${key})` }));

/** What the cards are made of, and how they were answered. */
function MixCard({ s, base, range, deck, kind }: { s: Stats; base: Stats; range: RangeKey; deck?: string; kind: "fsrs" | "rated" }) {
  const { t, copy, rangeName } = useCopy();
  const scope = deck ? `deck:"${deck}" ` : "", c = base.cards;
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
    open: () => navigate(`/browse?q=${encodeURIComponent(`${deck ? `deck:"${deck}" ` : ""}tag:${x.tag}`)}`), study: null,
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

const Track = ({ value, label }: { value: number; label: string }) => <div className="sd-track" role="img" aria-label={label}><i style={{ width: `${value * 100}%` }} /></div>;
const Orb = ({ label, onClick }: { label: string; onClick(): void }) => <button type="button" className="sd-orb" aria-label={label} title={label} onClick={onClick}><Play size={12} aria-hidden /></button>;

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
          const kids = live.filter((k) => k.name.startsWith(x.name + "::") && k.depth === x.depth + 1).length;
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
