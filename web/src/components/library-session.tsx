// The top of the Library: today's session (what's due and from where), the compact "done for today"
// panel once it's all done, and a full-screen celebration on every fifth day of a streak, shown once.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Check, FastForward, Play, Sprout, Upload } from "lucide-react";
import type { DeckNode, Stats } from "@/lib/api";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";
import { useFunMode } from "@/lib/fun";
import { fmtNumber, t as tr, useI18n } from "@/lib/i18n";
import { Mark } from "@/components/phone-shell";
import { DeckIcon } from "@/components/deck-icon";
import { MarketIcon, NotesIcon } from "@/components/nav-icons";
import { hasPicture } from "@/lib/deck-icons";
import { leafOf } from "@/components/move-deck";
import cheer from "@/assets/library/minimi-cheer.webp";
import { holidayArt } from "@/lib/holiday";
import { HolidayTrim } from "@/components/holiday";

const work = (d: DeckNode) => d.new + d.learning + d.review;

/**
 * Seconds per card for the time estimate, from recent days of mostly rated answers (a drill's runs can
 * take minutes each and would swamp it); 12 s before there's enough history.
 */
function perCard(stats: Stats | null) {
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
    <button {...p} className={cn("lib-primary inline-flex h-12 items-center justify-center gap-2.5 rounded-full px-6 text-[15.5px] font-semibold transition-[transform,filter] select-none disabled:opacity-50", className)}>
      {children}
    </button>
  );
}

/** The session card when something is due. Phone: three rings beside what's left. Desktop and tablet: bars per deck. */
export function SessionCard({ decks, stats, phone }: { decks: DeckNode[]; stats: Stats | null; phone?: boolean }) {
  return phone ? <SessionRingsCard decks={decks} stats={stats} /> : <SessionBars decks={decks} stats={stats} />;
}

/** Phone: what you've done today first (count, share and a bar), then what's left as three rings with its mix, and Continue. */
function SessionRingsCard({ decks, stats }: { decks: DeckNode[]; stats: Stats | null }) {
  const { t: i18n, fmtNumber: fn, fmtPercent } = useI18n();
  const names = new Set(decks.map((d) => d.name));
  const top = decks.filter((d) => !names.has(d.name.split("::").slice(0, -1).join("::")));
  const study = top.filter((d) => d.mode !== "watch");
  const t = study.reduce((a, d) => ({ n: a.n + d.new, l: a.l + d.learning, r: a.r + d.review, done: a.done + d.doneToday }), { n: 0, l: 0, r: 0, done: 0 });
  const due = t.n + t.l + t.r;
  const done = stats?.today.reviews ?? t.done;
  const total = done + due;
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <section aria-label={i18n("decks.session.todayAria")} className="lib-panel relative rounded-[24px] p-6 sm:p-8">
      <HolidayTrim />
      <div className="mx-auto w-full max-w-[24rem]">
        <div className="score-kicker font-semibold">{i18n("decks.session.todayTitle")}</div>
        <div className="mt-3 flex items-baseline justify-between gap-3">
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="lib-title text-[2.9rem] leading-[0.9] font-semibold tabular">{fn(done)}</span>
            <span className="truncate text-[16px] text-muted-foreground">{i18n("decks.session.ofTotalDone", { n: fn(total) })}</span>
          </div>
          <span className="shrink-0 text-[14px] text-muted-foreground tabular">{fmtPercent(total ? done / total : 0, { maximumFractionDigits: 0 })}</span>
        </div>
        <div className="mt-3.5 h-2 overflow-hidden rounded-full bg-foreground/15" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={i18n("decks.session.doneTodayAria")}>
          <span className="lib-bar-fill block h-full rounded-full bg-primary" style={{ width: `${done > 0 ? Math.max(pct, 1.5) : 0}%` }} />
        </div>
        <div className="mt-5 flex items-center gap-4">
          <SessionRings n={t.n} l={t.l} r={t.r} className="size-[4.75rem]" />
          <div className="min-w-0 flex-1">
            <div className="text-[16px] font-semibold">
              {rich(i18n("decks.session.leftCount", { n: "\0" }), <span className="tabular">{fn(due)}</span>)}{" "}
              <span className="font-medium text-muted-foreground">· {minutes(due * perCard(stats))}</span>
            </div>
            <div className="mt-1.5 grid w-max grid-cols-[auto_auto_auto] items-center gap-x-1.5 gap-y-[3px] text-[13.5px] font-semibold tabular">
              {([["new", t.n, "text-new", "decks.common.stateNewLower"], ["learn", t.l, "text-learn", "decks.common.stateLearningLower"], ["due", t.r, "text-review", "decks.common.stateDueLower"]] as const).filter(([, v]) => v > 0).map(([k, v, c, key]) => (
                <span key={k} className={cn("contents", c)}><Mark kind={k} /><span className="text-right">{fn(v)}</span><span className="font-medium text-muted-foreground">{i18n(key, { count: v })}</span></span>
              ))}
            </div>
          </div>
        </div>
        <PrimaryButton className="mt-5 w-full" onClick={() => navigate("/study")} aria-label={done > 0 ? i18n("decks.session.continueAria") : i18n("decks.session.startAria")}>
          <Play className="size-4 fill-current" />{done > 0 ? i18n("decks.session.continue") : i18n("decks.session.start")}
        </PrimaryButton>
      </div>
    </section>
  );
}

/** Today's work as three rings, the Library's deck-ring language at full size: each ring is that kind's share of what's left. */
function SessionRings({ n, l, r, className, stroke = 3.4, center }: { n: number; l: number; r: number; className?: string; stroke?: number; center?: React.ReactNode }) {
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
      {center && <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">{center}</div>}
    </div>
  );
}

const STARTER_HIDE_KEY = "etude.starterShelfHidden";
const STARTER_MAX_CARDS = 25;
const STARTER_MAX_TOP_DECKS = 2;

/** True when a library is still small enough that onboarding shortcuts are more useful than a full deck breakdown. */
export function isStarterLibrary(decks: DeckNode[] | null, coursesCount = 0) {
  if (!decks || decks.length === 0 || coursesCount > 0) return false;
  const names = new Set(decks.map((d) => d.name));
  const top = decks.filter((d) => !names.has(d.name.split("::").slice(0, -1).join("::")));
  const totalCards = top.reduce((a, d) => a + d.cards, 0);
  return top.length <= STARTER_MAX_TOP_DECKS && totalCards < STARTER_MAX_CARDS;
}

/** Single segmented ring for compact sessions: only draws arcs for states that actually have cards due. */
function CompactRing({ n, l, r, due }: { n: number; l: number; r: number; due: number }) {
  const { fmtNumber: fn } = useI18n();
  const total = Math.max(1, n + l + r);
  const rad = 19;
  const circ = 2 * Math.PI * rad;
  const segs = [
    { v: n, color: "var(--new)" },
    { v: l, color: "var(--learn)" },
    { v: r, color: "var(--review)" },
  ].filter((s) => s.v > 0);
  const gap = segs.length > 1 ? 4 : 0;
  let offset = 0;
  return (
    <div className="relative grid size-12 shrink-0 place-items-center" aria-hidden>
      <svg viewBox="0 0 46 46" className="size-full">
        <circle cx="23" cy="23" r={rad} fill="none" stroke="var(--new)" strokeOpacity={0.16} strokeWidth="3.6" />
        {segs.map(({ v, color }, i) => {
          const len = Math.max(4, (v / total) * circ - gap);
          const dashOffset = -offset;
          offset += (v / total) * circ;
          return (
            <circle
              key={i}
              cx="23"
              cy="23"
              r={rad}
              fill="none"
              stroke={color}
              strokeWidth="3.6"
              strokeLinecap="round"
              strokeDasharray={`${len} ${circ}`}
              strokeDashoffset={dashOffset}
              transform="rotate(-90 23 23)"
            />
          );
        })}
      </svg>
      <span className="pointer-events-none absolute text-[15.5px] leading-none font-bold text-foreground tabular">{fn(due)}</span>
    </div>
  );
}

/** Desktop and tablet: the total, its kinds, Start, and concentric activity rings beside a clean deck queue — or a compact single-row strip when there's only one small deck due. */
function SessionBars({ decks, stats }: { decks: DeckNode[]; stats: Stats | null }) {
  const { t: i18n, fmtNumber: fn, fmtPercent } = useI18n();
  const names = new Set(decks.map((d) => d.name));
  const top = decks.filter((d) => !names.has(d.name.split("::").slice(0, -1).join("::")));
  const study = top.filter((d) => d.mode !== "watch");
  const t = study.reduce((a, d) => ({ n: a.n + d.new, l: a.l + d.learning, r: a.r + d.review, done: a.done + d.doneToday }), { n: 0, l: 0, r: 0, done: 0 });
  const due = t.n + t.l + t.r;
  const totalCards = top.reduce((a, d) => a + d.cards, 0);
  const from = study.filter((d) => work(d) > 0).sort((a, b) => work(b) - work(a));
  const shown = from.slice(0, 4);
  const rest = from.slice(shown.length);
  const done = stats?.today.reviews ?? t.done;
  const total = done + due;
  const activeKinds = (t.n > 0 ? 1 : 0) + (t.l > 0 ? 1 : 0) + (t.r > 0 ? 1 : 0);
  const compact = from.length <= 1 && (totalCards < STARTER_MAX_CARDS || (activeKinds === 1 && done === 0));
  const isFirstSession = done === 0 && (stats?.streak ?? 0) === 0 && totalCards < STARTER_MAX_CARDS;

  if (compact) {
    const singleDeck = from[0] ? leafOf(from[0].name) : null;
    return (
      <section aria-label={i18n("decks.session.todayAria")} className="lib-panel relative flex flex-wrap items-center justify-between gap-4 rounded-[24px] px-5 py-4 sm:px-6">
        <HolidayTrim />
        <div className="flex min-w-0 items-center gap-4">
          <CompactRing n={t.n} l={t.l} r={t.r} due={due} />
          <div className="min-w-0">
            <div className="text-[16px] leading-snug font-semibold tracking-[-0.015em] text-foreground">
              {isFirstSession ? i18n("decks.session.firstSessionReady") : i18n("decks.session.todayTitle")}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13.5px] text-muted-foreground tabular">
              {t.n > 0 && <span className="font-semibold text-new">{i18n("decks.common.countNew", { n: fn(t.n) })}</span>}
              {t.l > 0 && <span className="font-semibold text-learn">{i18n("decks.common.countLearning", { n: fn(t.l) })}</span>}
              {t.r > 0 && <span className="font-semibold text-review">{i18n("decks.common.countDue", { n: fn(t.r) })}</span>}
              <span aria-hidden className="text-muted-foreground/50">·</span>
              <span>{minutes(due * perCard(stats))}</span>
              {singleDeck && (
                <>
                  <span aria-hidden className="text-muted-foreground/50">·</span>
                  <span className="truncate">{singleDeck}</span>
                </>
              )}
              {done > 0 && (
                <>
                  <span aria-hidden className="text-muted-foreground/50">·</span>
                  <span>{i18n("decks.session.cardsDoneToday", { count: done, n: fn(done) })}</span>
                </>
              )}
            </div>
          </div>
        </div>
        <PrimaryButton className="h-11 shrink-0 px-6 text-[15px]" onClick={() => navigate("/study")} aria-label={done > 0 ? i18n("decks.session.continueAria") : i18n("decks.session.startAria")}>
          <Play className="size-3.5 fill-current" />{done > 0 ? i18n("decks.session.continue") : i18n("decks.session.start")}
        </PrimaryButton>
      </section>
    );
  }

  return (
    <section aria-label={i18n("decks.session.todayAria")} className={cn("lib-panel relative rounded-[24px] p-6 sm:p-8", "@3xl:grid @3xl:grid-cols-[minmax(0,1fr)_auto] @3xl:items-center @3xl:gap-10")}>
      <HolidayTrim />
      <div className="min-w-0 @min-[36rem]:grid @min-[36rem]:grid-cols-[minmax(0,1fr)_minmax(13rem,16rem)] @min-[36rem]:items-center @min-[36rem]:gap-x-8 @3xl:block">
        <div className="min-w-0">
          <div className="score-kicker font-semibold">{i18n("decks.session.todayTitle")}</div>
          <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="lib-title text-[3.4rem] leading-[0.9] font-semibold tabular sm:text-[3.6rem]">{fn(due)}</span>
            <span className="text-[16px] text-muted-foreground">{i18n("decks.session.cardsWithTime", { count: due, time: minutes(due * perCard(stats)) })}</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13.5px] font-semibold tabular">
            {t.n > 0 && <span className="inline-flex items-center gap-1.5 text-new"><Mark kind="new" />{i18n("decks.common.countNew", { n: fn(t.n) })}</span>}
            {t.l > 0 && <span className="inline-flex items-center gap-1.5 text-learn"><Mark kind="learn" />{i18n("decks.common.countLearning", { n: fn(t.l) })}</span>}
            {t.r > 0 && <span className="inline-flex items-center gap-1.5 text-review"><Mark kind="due" />{i18n("decks.common.countDue", { n: fn(t.r) })}</span>}
          </div>
        </div>
        <div className="mt-7 min-w-0 @min-[36rem]:mt-0 @3xl:mt-7">
          <PrimaryButton className="w-full @3xl:max-w-[18rem]" onClick={() => navigate("/study")} aria-label={done > 0 ? i18n("decks.session.continueAria") : i18n("decks.session.startAria")}>
            <Play className="size-4 fill-current" />{done > 0 ? i18n("decks.session.continue") : i18n("decks.session.start")}
          </PrimaryButton>
          {done > 0 && <p className="mt-3 text-[13.5px] text-muted-foreground @min-[36rem]:text-center @3xl:text-left">{i18n("decks.session.cardsDoneToday", { count: done, n: fn(done) })}</p>}
        </div>
      </div>

      <div className="mt-6 flex items-center gap-7 @3xl:mt-0">
        {shown.length > 0 && (
          <ul className="flex min-w-[11rem] flex-1 flex-col gap-0.5 @3xl:min-w-[13.5rem]" aria-label={i18n("decks.session.sourcesAria")}>
            {shown.map((d) => (
              <li key={d.id}>
                <button
                  onClick={() => navigate(`/study?deck=${encodeURIComponent(d.name)}`)}
                  className="group flex h-8 w-full items-center gap-2.5 rounded-[10px] px-2 text-left text-[14px] transition-colors hover:bg-foreground/[0.05]"
                >
                  <span className="flex size-5 shrink-0 items-center justify-center">
                    {hasPicture(d.icon) ? <DeckIcon icon={d.icon} size={20} /> : <span className="size-1.5 rounded-full bg-muted-foreground/45" />}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground/90 group-hover:text-foreground">{leafOf(d.name)}</span>
                  <span className="shrink-0 text-[13.5px] font-medium text-muted-foreground tabular">{fn(work(d))}</span>
                </button>
              </li>
            ))}
            {rest.length > 0 && (
              <li className="flex h-7 items-center justify-between px-2 pl-[2.375rem] text-[13px] text-muted-foreground/80">
                <span className="truncate">{i18n("decks.session.andMoreDecks", { count: rest.length, n: fn(rest.length) })}</span>
                <span className="shrink-0 tabular">{fn(rest.reduce((a, d) => a + work(d), 0))}</span>
              </li>
            )}
          </ul>
        )}
        <SessionRings
          n={t.n}
          l={t.l}
          r={t.r}
          stroke={3.2}
          className="size-[136px] sm:size-[148px]"
          center={
            done > 0 && total > 0 ? (
              <>
                <span className="tabular text-[19px] leading-none font-semibold tracking-[-0.02em] text-foreground">
                  {fmtPercent(done / total, { maximumFractionDigits: 0 })}
                </span>
                <span className="mt-1 text-[10px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                  {fn(done)}/{fn(total)}
                </span>
              </>
            ) : undefined
          }
        />
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ starter onboarding shelf

/** Dismissible 3-tile onboarding shelf shown below the hero while the user's library is still tiny. */
export function StarterShelf({ onImport }: { onImport(): void }) {
  const { t } = useI18n();
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(STARTER_HIDE_KEY) === "1";
    } catch {
      return false;
    }
  });
  if (hidden) return null;
  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(STARTER_HIDE_KEY, "1");
    } catch {
      // ignore storage errors
    }
  };
  const tiles = [
    {
      key: "market",
      icon: MarketIcon,
      title: t("decks.starter.marketTitle"),
      desc: t("decks.starter.marketDesc"),
      onClick: () => navigate("/market"),
    },
    {
      key: "import",
      icon: Upload,
      title: t("decks.starter.importTitle"),
      desc: t("decks.starter.importDesc"),
      onClick: onImport,
    },
    {
      key: "notes",
      icon: NotesIcon,
      title: t("decks.starter.notesTitle"),
      desc: t("decks.starter.notesDesc"),
      onClick: () => navigate("/notes"),
    },
  ] as const;

  return (
    <section aria-label={t("decks.starter.title")} className="mt-5" data-loaded-fade>
      <div className="mb-2.5 flex items-center justify-between">
        <span className="score-kicker font-semibold">{t("decks.starter.title")}</span>
        <button
          type="button"
          onClick={dismiss}
          className="rounded-md px-1.5 py-0.5 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
        >
          {t("decks.starter.hide")}
        </button>
      </div>
      <div className="grid grid-cols-1 gap-2.5 @min-[36rem]:grid-cols-3">
        {tiles.map(({ key, icon: Icon, title, desc, onClick }) => (
          <button
            key={key}
            type="button"
            onClick={onClick}
            className="lib-panel group flex flex-col gap-3 rounded-[20px] p-4 text-left transition-[background-color,border-color,transform] duration-150 hover:border-foreground/15 hover:bg-foreground/[0.04] active:scale-[0.99]"
          >
            <div className="flex items-center justify-between gap-2">
              <Icon className="size-[19px] text-muted-foreground transition-colors group-hover:text-foreground" strokeWidth={1.8} />
              <ArrowUpRight className="size-4 text-muted-foreground opacity-45 transition-[color,opacity,transform] duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground group-hover:opacity-100" />
            </div>
            <div>
              <div className="text-[14px] leading-snug font-semibold text-foreground">{title}</div>
              <div className="mt-1 text-[12.5px] leading-[1.4] text-muted-foreground">{desc}</div>
            </div>
          </button>
        ))}
      </div>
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
function week(stats: Stats | null) {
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

export function WeekDots({ stats, size = "sm" }: { stats: Stats | null; size?: "sm" | "lg" }) {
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
export function DonePanel({ decks, stats, phone }: { decks: DeckNode[]; stats: Stats | null; phone?: boolean }) {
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
        <button onClick={() => navigate("/study?ahead=1")} className={cn("lib-dotted inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-semibold", phone && "w-full")}>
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
export function useMilestone(stats: Stats | null, allDone: boolean) {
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

export function StreakCelebration({ open, stats, onClose }: { open?: boolean; stats: Stats | null; onClose(): void }) {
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
