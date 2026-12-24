import { Action } from "@/components/ui/workspace";
import { useEffect, useState } from "react";
import { Activity, BookOpen, Clock3, Database, FileCode, FileText, Globe, Library, MessageCircle, Shapes, SquareKanban } from "lucide-react";
import { Bars, Keys, StackBar, dayKey, fmtDay, fmtDuration, parseDay, type Part } from "@/components/stats-charts";
import { api, type ActivityKind, type ActivitySummary } from "@/lib/api";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { t, useI18n } from "@/lib/i18n";
import { useNarrow } from "@/lib/device";
import { num } from "./model";
import { Empty, Kv, Row2, Section, Seg, rich } from "./layout";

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
export function ActivityStats({ onlyRecorded = false }: { onlyRecorded?: boolean }) {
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
