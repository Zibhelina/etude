// The top of the Library: today's session (what's due and from where), the compact "done for today"
// panel once it's all done, and a full-screen celebration on every fifth day of a streak, shown once.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Clock3, FastForward, Play, Sprout } from "lucide-react";
import { WinterSkinFx } from "./winter-skin-fx";
import { isAnimatedSkin, skinUrl } from "@/lib/deck-skins";
import { useEtudeSrc } from "@/lib/local-url";
import type { DeckNode, LibraryStats, Stats } from "@/lib/api";

type SessionStats = LibraryStats | Stats | null;
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";
import { useFunMode } from "@/lib/fun";
import { fmtNumber, t as tr, useI18n } from "@/lib/i18n";
import { Mark } from "@/components/phone-shell";
import cheer from "@/assets/library/minimi-cheer.webp";
import { holidayArt } from "@/lib/holiday";
import { HolidayTrim } from "@/components/holiday";
import { studyRemainingCounts } from "@/lib/study-counts";

/**
 * Seconds per card for the time estimate, from recent days of mostly rated answers (a drill's runs can
 * take minutes each and would swamp it); 12 s before there's enough history.
 */
function perCard(stats: SessionStats) {
  const d = (stats?.days ?? []).filter((x) => x.reviews > 0 && x.runs <= x.reviews * 0.1);
  const n = d.reduce((a, x) => a + x.reviews + x.runs, 0);
  const ms = d.reduce((a, x) => a + x.ms, 0);
  return n >= 15 && ms > 0 ? Math.min(45, Math.max(4, ms / n / 1000)) : 12;
}

function minutes(sec: number) {
  const m = Math.round(sec / 60);
  return m < 1
    ? tr("decks.session.underAMinute")
    : m < 90
      ? tr("decks.session.aboutMinutes", { n: fmtNumber(m) })
      : tr("decks.session.aboutHours", { n: fmtNumber(Math.round(m / 6) / 10) });
}

function rich(template: string, node: React.ReactNode) {
  const i = template.indexOf("\0");
  if (i < 0) return template;
  return <>{template.slice(0, i)}{node}{template.slice(i + 1)}</>;
}

/** The pill button with the pressed edge, used for the main actions here. */
export function PrimaryButton({ className, children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...p} className={cn("lib-primary inline-flex h-12 items-center justify-center gap-2.5 rounded-[var(--et-r-md)] px-6 text-[15.5px] font-semibold transition-[transform,filter] select-none disabled:opacity-50", className)}>
      {children}
    </button>
  );
}

/** The session card when something is due. Phone: three rings beside what's left. Desktop and tablet receive only top-level decks. */
export function SessionCard({ decks, stats, phone }: { decks: DeckNode[]; stats: SessionStats; phone?: boolean }) {
  return phone ? <SessionRingsCard decks={decks} stats={stats} /> : <SessionSummary decks={decks} stats={stats} />;
}

/** Phone: open editorial canvas session summary (exact match to approved Decks studio). */
function SessionRingsCard({ decks, stats }: { decks: DeckNode[]; stats: SessionStats }) {
  const { t: i18n, fmtNumber: fn, fmtPercent } = useI18n();
  const names = new Set(decks.map((d) => d.name));
  const top = decks.filter((d) => !names.has(d.name.split("::").slice(0, -1).join("::")));
  const study = top.filter((d) => d.mode !== "watch");
  const t = study.reduce((a, d) => {
    const rem = studyRemainingCounts(d);
    return { n: a.n + rem.new, l: a.l + rem.learning, r: a.r + rem.review, done: a.done + d.doneToday };
  }, { n: 0, l: 0, r: 0, done: 0 });
  const due = t.n + t.l + t.r;
  const done = stats?.today.reviews ?? t.done;
  const total = done + due;
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <section
      aria-label={i18n("decks.session.todayAria")}
      className="relative pt-3 pb-2"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-[32px] leading-[1.05] font-semibold tracking-[-0.04em] text-foreground tabular">
              {rich(i18n("decks.session.leftCount", { n: "\0" }), <span className="tabular">{fn(due)}</span>)}
            </span>
            <span className="text-[13.5px] font-medium text-muted-foreground">
              {minutes(due * perCard(stats))}
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] font-medium tabular">
            {([["new", t.n, "text-new", "decks.common.stateNewLower"], ["learn", t.l, "text-learn", "decks.common.stateLearningLower"], ["due", t.r, "text-review", "decks.common.stateDueLower"]] as const).map(([k, v, c, key]) => (
              <span key={k} className={cn("inline-flex items-center gap-1.5", c)}>
                <Mark kind={k} />
                <span className="font-semibold text-foreground">{fn(v)}</span>
                <span className="text-muted-foreground">{i18n(key, { count: v })}</span>
              </span>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={() => navigate("/study")}
          aria-label={done > 0 ? i18n("decks.session.continueAria") : i18n("decks.session.startAria")}
          className="inline-flex h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-[var(--et-r-md)] bg-primary px-5 text-[14.5px] font-semibold text-primary-foreground transition-transform active:scale-[0.97]"
        >
          <Play className="size-3.5 fill-current" />
          <span>{done > 0 ? i18n("decks.session.continue") : i18n("decks.session.start")}</span>
        </button>
      </div>

      <div
        className="mt-4 h-[3px] overflow-hidden rounded-full bg-foreground/12"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-label={i18n("decks.session.doneTodayAria")}
      >
        <span
          className="lib-bar-fill block h-full rounded-full bg-primary"
          style={{ transform: `scaleX(${done > 0 ? Math.max(pct, 1.5) / 100 : 0})` }}
        />
      </div>
      <div className="mt-2 flex items-center justify-between text-[12px] font-medium text-muted-foreground tabular">
        <span>{`${fn(done)} ${i18n("decks.session.ofTotalDone", { n: fn(total) })}`}</span>
        <span>{fmtPercent(total ? done / total : 0, { maximumFractionDigits: 0 })}</span>
      </div>
    </section>
  );
}

/** Today's work as three rings, the Library's deck-ring language at full size: each ring is that kind's share of what's left. */
export function SessionRings({ n, l, r, className, stroke = 3.4 }: { n: number; l: number; r: number; className?: string; stroke?: number }) {
  const total = Math.max(1, n + l + r);
  const rings = [
    { v: n, color: "var(--new)", rad: 21 },
    { v: l, color: "var(--learn)", rad: 16.4 },
    { v: r, color: "var(--review)", rad: 11.8 },
  ];
  return (
    <div className={cn("relative grid shrink-0 place-items-center", className)}>
      <svg viewBox="0 0 46 46" className="size-full" aria-hidden>
        {rings.map(({ v, color, rad }) => {
          const circ = 2 * Math.PI * rad;
          return (
            <g key={rad}>
              <circle cx="23" cy="23" r={rad} fill="none" stroke={color} strokeOpacity={0.16} strokeWidth={stroke} />
              {v > 0 && <circle className="lib-ring-arc" cx="23" cy="23" r={rad} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${Math.max(v / total, 0.04) * circ} ${circ}`} transform="rotate(-90 23 23)" style={{ "--lib-ring-c": `${Math.max(v / total, 0.04) * circ}` } as React.CSSProperties} />}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function SessionCover({ skin, fallback, className }: { skin?: string; fallback: string; className: string }) {
  const src = useEtudeSrc(skinUrl(skin));
  const [failed, setFailed] = useState<string>();
  const custom = src && src !== failed;
  const activeSkin = custom ? skin : `skin:${fallback}`;
  return (
    <span className={cn("absolute bottom-0 left-1/2 aspect-[3/4] w-[45%] -translate-x-1/2 origin-bottom overflow-hidden rounded-[7%] shadow-[0_3px_12px_#0004] ring-1 ring-black/10 motion-safe:transition-transform motion-safe:duration-300", className)}>
      <img src={custom ? src : skinUrl(activeSkin)} onError={() => setFailed(src)} alt="" draggable={false} className="absolute inset-0 size-full object-cover" />
      {isAnimatedSkin(activeSkin) && <WinterSkinFx skin={activeSkin} mode="fan" />}
    </span>
  );
}

/** Use covers from the current queue when available, with a consistent illustration for unstyled decks. */
function SessionHand({ decks }: { decks: DeckNode[] }) {
  const skins = new Set<string>();
  for (const d of decks) {
    if (d.config?.skin && studyRemainingCounts(d).total > 0) skins.add(d.config.skin);
    if (skins.size === 3) break;
  }
  const [front, left, right] = skins;
  return (
    <div aria-hidden className="pointer-events-none relative h-16 w-[6rem] shrink-0 -translate-y-1 select-none @xl:h-[6.5rem] @xl:w-[9.75rem]">
      <SessionCover skin={left} fallback="engraved-botany" className="-translate-x-[78%] -rotate-[17deg] motion-safe:group-hover/session:-rotate-[23deg]" />
      <SessionCover skin={right} fallback="engraved-origami" className="-translate-x-[22%] rotate-[17deg] motion-safe:group-hover/session:rotate-[23deg]" />
      <SessionCover skin={front} fallback="crane-moon" className="-translate-y-[10%] motion-safe:group-hover/session:-translate-y-[14%]" />
    </div>
  );
}

/** Desktop/tablet: show the queue once. The deck tree below owns per-deck actions. */
function SessionSummary({ decks, stats }: { decks: DeckNode[]; stats: SessionStats }) {
  const { t, fmtNumber: fn, fmtPercent } = useI18n();
  const study = decks.filter((d) => d.mode !== "watch");
  const dueNew = study.reduce((sum, d) => sum + d.new, 0);
  const learning = study.reduce((sum, d) => sum + studyRemainingCounts(d).learning, 0);
  const review = study.reduce((sum, d) => sum + d.review, 0);
  const due = dueNew + learning + review;
  const done = stats?.today.reviews ?? study.reduce((sum, d) => sum + d.doneToday, 0);
  const total = done + due;
  const progress = total ? done / total : 0;
  const first = !done && !stats?.streak && decks.reduce((sum, d) => sum + d.cards, 0) < 25;
  const kinds = [
    { value: dueNew, color: "text-new", kind: "new" as const, key: "decks.common.countNew" },
    { value: learning, color: "text-learn", kind: "learn" as const, key: "decks.common.countLearning" },
    { value: review, color: "text-review", kind: "due" as const, key: "decks.common.countDue" },
  ].filter(({ value }) => value > 0);

  return (
    <section aria-label={t("decks.session.todayAria")} className="group/session relative grid items-center gap-4 rounded-xl border border-border bg-foreground/[0.035] grid-cols-[minmax(0,1fr)_auto] p-4 @md:grid-cols-[auto_minmax(0,1fr)_auto] @xl:gap-7 @xl:px-7 @xl:py-5">
      <HolidayTrim />
      <div className="hidden @md:block"><SessionHand decks={study} /></div>
      <div className="min-w-0 tabular">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
          <h2 className="text-sm font-medium">{first ? t("decks.session.firstSessionReady") : t("decks.session.todayTitle")}</h2>
          {done > 0 && <span className="inline-flex items-center gap-1 text-xs"><Check aria-hidden className="size-3.5 shrink-0 text-primary" />{t("decks.session.cardsDoneToday", { count: done, n: fn(done) })}</span>}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="text-[1.6rem] leading-tight font-semibold tracking-[-0.035em] @xl:text-[2rem]">{t("decks.common.cardsCount", { count: due, n: fn(due) })}</span>
          <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground"><Clock3 aria-hidden className="size-3.5" />{minutes(due * perCard(stats))}</span>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-foreground/90 @xl:gap-x-4 @xl:text-[13px]">
          {kinds.map(({ value, color, key, kind }) => (
            <span key={key} className="inline-flex items-center gap-1.5">
              <Mark kind={kind} className={cn("size-2.5", color)} />{t(key, { n: fn(value) })}
            </span>
          ))}
        </div>
        <div className="mt-3 flex items-center gap-3">
          <div role="progressbar" aria-label={t("decks.session.doneTodayAria")} aria-valuemin={0} aria-valuenow={done} aria-valuemax={total}
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/10">
            <span className="lib-bar-fill block h-full rounded-full bg-primary" style={{ width: `${progress * 100}%` }} />
          </div>
          <span className="text-xs font-medium text-muted-foreground">{fmtPercent(progress, { maximumFractionDigits: 0 })}</span>
        </div>
      </div>
      <button
        className="lib-play flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary @lg:size-14"
        onClick={() => navigate("/study")}
        aria-label={done > 0 ? t("decks.session.continueAria") : t("decks.session.startAria")}
        title={done > 0 ? t("decks.session.continue") : t("decks.session.start")}
      >
        <Play aria-hidden className="size-4 translate-x-px fill-current @lg:size-5" />
      </button>
    </section>
  );
}

// ------------------------------------------------------------------ done for today

const WEEKDAY_KEYS = [
  "decks.session.weekdayMon",
  "decks.session.weekdayTue",
  "decks.session.weekdayWed",
  "decks.session.weekdayThu",
  "decks.session.weekdayFri",
  "decks.session.weekdaySat",
  "decks.session.weekdaySun",
] as const;

/** This week, Monday first: which days had study, and which one is today. */
function week(stats: SessionStats) {
  const studied = new Set((stats?.days ?? []).filter((d) => d.reviews + d.runs > 0).map((d) => d.day));
  const today = stats?.today.day ? new Date(stats.today.day + "T12:00:00") : new Date();
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  return WEEKDAY_KEYS.map((labelKey, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const isToday = key === stats?.today.day;
    return { labelKey, date: d, on: studied.has(key) || (isToday && !!stats && stats.today.reviews + stats.today.runs > 0), today: isToday, future: d > today };
  });
}

export function Flame({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={cn("shrink-0", className)} aria-hidden>
      <defs>
        <linearGradient id="lib-flame" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--lib-streak-hi)" />
          <stop offset="1" stopColor="var(--lib-streak)" />
        </linearGradient>
      </defs>
      <path fill="url(#lib-flame)" d="M12 21c4 0 6.5-2.6 6.5-6.2 0-4.3-3.7-6.6-4.6-10.3-2.6 1.6-3.6 4-3.4 6.1-1.3-.6-2-1.9-2.2-3.2C6.6 9 5.5 11.2 5.5 14.8 5.5 18.4 8 21 12 21z" />
    </svg>
  );
}

export function WeekDots({ stats, size = "sm" }: { stats: SessionStats; size?: "sm" | "lg" }) {
  const { t, fmtDate } = useI18n();
  return (
    <div role="group" className={cn("flex", size === "lg" ? "gap-2.5" : "gap-2")} aria-label={t("decks.session.thisWeekAria")}>
      {week(stats).map((d, i) => {
        const day = t(d.labelKey);
        const fullDay = fmtDate(d.date, { weekday: "long" });
        const aria = d.on && d.today
          ? t("decks.session.weekDotStudiedToday", { day: fullDay })
          : d.on
            ? t("decks.session.weekDotStudied", { day: fullDay })
            : d.today
              ? t("decks.session.weekDotToday", { day: fullDay })
              : fullDay;
        return (
          <div key={i} role="img" className="flex flex-col items-center gap-1.5" aria-label={aria}>
            <span
              className={cn("lib-day grid place-items-center rounded-full", size === "lg" ? "size-10" : "size-[1.6rem]", d.on && "on", d.today && "today")}
              style={d.on ? { animationDelay: `${i * 50}ms` } : undefined}
            >
              {d.on && <Check className={size === "lg" ? "size-5" : "size-3.5"} strokeWidth={3.2} />}
            </span>
            <small className={cn("text-[10.5px] font-bold", d.today ? "text-[var(--lib-streak-ink)]" : d.on ? "text-muted-foreground" : "text-muted-foreground/50")}>{day}</small>
          </div>
        );
      })}
    </div>
  );
}

/** Nothing left today: the streak, what today took, and what's next. */
export function DonePanel({ decks, stats, phone }: { decks: DeckNode[]; stats: SessionStats; phone?: boolean }) {
  const { t, fmtNumber: fn, fmtPercent } = useI18n();
  const today = stats?.today;
  const did = (today?.reviews ?? 0) + (today?.runs ?? 0);
  const rated = today ? today.reviews : 0;
  const passRatio = rated ? (rated - (today?.again ?? 0)) / rated : null;
  const unseen = decks.filter((d) => d.depth === 0 && d.mode !== "watch").reduce((a, d) => a + d.unseen, 0);
  const tomorrow = stats?.forecast[1]?.due ?? null;
  const streak = stats?.streak ?? 0;
  const facts = did
    ? [
        t("decks.common.cardsCount", { count: did, n: fn(did) }),
        today!.ms >= 60_000 ? t("decks.session.minutesSpent", { n: fn(Math.round(today!.ms / 60_000)) }) : null,
        passRatio != null ? t("decks.session.percentRemembered", { pct: fmtPercent(passRatio, { maximumFractionDigits: 0 }) }) : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : t("decks.session.nothingDueNow");
  return (
    <section aria-label={t("decks.common.doneForToday")} className="lib-panel rounded-[24px] px-6 py-5 sm:px-7">
      <div className={cn("flex gap-x-6 gap-y-4", phone ? "flex-col" : "flex-wrap items-center")}>
        <div className="flex min-w-0 flex-1 items-center gap-4">
          {streak > 0 && (
            <span className="flex items-center gap-1" aria-label={t("decks.session.dayStreakAria", { count: streak, n: fn(streak) })}>
              <Flame size={26} />
              <b className="text-[1.9rem] leading-none font-extrabold tracking-tight text-[var(--lib-streak)] tabular">{fn(streak)}</b>
            </span>
          )}
          <div className="min-w-0">
            <div className="lib-title text-[1.4rem] leading-tight font-semibold">{did ? t("decks.session.doneHeadline") : t("decks.session.caughtUpHeadline")}</div>
            <div className={cn("mt-0.5 text-muted-foreground", phone ? "text-[13.5px]" : "text-[14.5px]")}>{facts}</div>
          </div>
        </div>
        <WeekDots stats={stats} />
      </div>
      <div className="lib-rule my-4 h-px" />
      <div className={cn("flex gap-3", phone ? "flex-col" : "flex-wrap items-center")}>
        {unseen > 0 && (
          <PrimaryButton className={cn("h-11 px-5 text-[15px]", phone && "w-full")} onClick={() => navigate("/study?q=is%3Anew")}>
            <Sprout className="size-4" />{t("decks.session.learnNewCards")}
          </PrimaryButton>
        )}
        <button onClick={() => navigate("/study?ahead=1")} className={cn("lib-dotted inline-flex h-11 items-center justify-center gap-2 rounded-[var(--et-r-md)] px-5 text-[15px] font-semibold", phone && "w-full")}>
          <FastForward className="size-4" />{t("decks.common.practiceAhead")}
        </button>
        {tomorrow != null && (
          <span className={cn("text-[14.5px] text-muted-foreground tabular", phone ? "text-[13.5px]" : "ml-auto")}>
            {rich(t("decks.session.dueTomorrow", { n: "\0" }), <b className="font-semibold text-foreground">{fn(tomorrow)}</b>)}
          </span>
        )}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ the celebration

const SEEN = "etude.streakCelebrated";
const line = (n: number) =>
  n === 5
    ? tr("decks.session.streakLine5")
    : n === 10
      ? tr("decks.session.streakLine10")
      : tr("decks.session.streakLineOther", { n: fmtNumber(n) });

/** True once per milestone: the streak is a multiple of 5, today counted, and it hasn't been shown. */
export function useMilestone(stats: SessionStats, allDone: boolean) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!stats || !allDone) return;
    const n = stats.streak;
    const did = stats.today.reviews + stats.today.runs > 0;
    const key = `${stats.today.day}:${n}`;
    if (n > 0 && n % 5 === 0 && did && localStorage.getItem(SEEN) !== key) setShow(true);
  }, [stats, allDone]);
  const close = () => {
    if (stats) localStorage.setItem(SEEN, `${stats.today.day}:${stats.streak}`);
    setShow(false);
  };
  return { show, close };
}

export function StreakCelebration({ open, stats, onClose }: { open?: boolean; stats: SessionStats; onClose(): void }) {
  const { t, fmtNumber: fn } = useI18n();
  const fun = useFunMode();
  const controlled = open !== undefined;
  const [localOpen, setLocalOpen] = useState(true);
  const isOpen = controlled ? Boolean(open && stats) : localOpen && Boolean(stats);
  const presence = usePresence(isOpen, EXIT_MS.modal);
  const shown = useRetainedValue(isOpen ? stats : null, presence.mounted);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const finishedRef = useRef(false);
  const dismiss = useCallback(() => {
    if (controlled) closeRef.current();
    else setLocalOpen(false);
  }, [controlled]);
  useEffect(() => {
    if (!controlled && !localOpen && !presence.mounted && !finishedRef.current) {
      finishedRef.current = true;
      closeRef.current();
    }
  }, [controlled, localOpen, presence.mounted]);
  useEffect(() => {
    if (!isOpen) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        dismiss();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [isOpen, dismiss]);
  const confetti = useMemo(() => Array.from({ length: 26 }, (_, i) => ({ x: (i * 37) % 100, d: (i % 7) * 120, r: (i * 53) % 360, c: i % 5 })), []);
  if (!presence.mounted || !shown) return null;
  const n = shown.streak;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("decks.session.dayStreakAria", { count: n, n: fn(n) })}
      className="lib-celebrate fixed inset-0 z-[60] grid place-items-center overflow-y-auto bg-background"
      {...presence.props}
    >
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
        {confetti.map((p, i) => <b key={i} className="lib-confetti" style={{ left: `${p.x}%`, animationDelay: `${p.d}ms`, ["--r" as string]: `${p.r}deg`, background: `var(--lib-confetti-${p.c})` }} />)}
      </div>
      <div className="relative flex max-w-[28rem] flex-col items-center px-6 py-10 text-center">
        {fun ? (
          <>
            <div className="relative grid h-[12rem] w-[12rem] place-items-end sm:h-[13.5rem] sm:w-[13rem]">
              <span className="lib-burst" aria-hidden>{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ ["--a" as string]: `${i * 26}deg`, animationDelay: `${(i % 4) * 80}ms` }} />)}</span>
              <img src={holidayArt(cheer)} alt={t("decks.session.minimiCheeringAlt")} className="lib-cheer w-full" draggable={false} />
            </div>
            <p className="mt-6 text-[17px] font-semibold">{line(n)}</p>
          </>
        ) : (
          <Flame size={120} />
        )}
        <div className="mt-5 flex items-center gap-1">
          <Flame size={64} />
          <b className="lib-pop text-[4.4rem] leading-none font-extrabold tracking-[-0.04em] text-[var(--lib-streak)] tabular sm:text-[5.25rem]">{fn(n)}</b>
        </div>
        <div className="mb-5 text-[20px] font-bold text-[var(--lib-streak-ink)]">{t("decks.session.dayStreakLabel")}</div>
        <WeekDots stats={shown} size="lg" />
        <p className="mt-6 mb-7 text-[15px] leading-relaxed text-balance text-muted-foreground">{t("decks.session.streakBody", { count: n, n: fn(n) })}</p>
        <PrimaryButton className="h-[3.25rem] w-full max-w-[21rem] text-[17px]" onClick={dismiss}>{t("decks.session.continue")}</PrimaryButton>
      </div>
    </div>
  );
}
