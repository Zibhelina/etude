import { useEffect, useState } from "react";
import { CalendarDays, Shapes, Target } from "lucide-react";
import { api, type ConceptMap, type LearnerSummary, type StatsScheduler } from "@/lib/api";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { fmtFixedPercent, useI18n } from "@/lib/i18n";
import { num, pct, shortName } from "./model";
import { Section, rich } from "./layout";

const CONCEPT_DOT: Record<string, string> = { mastered: "bg-good", "in-progress": "bg-highlight", unlocked: "bg-muted-foreground/60", locked: "bg-transparent ring-1 ring-inset ring-muted-foreground/50" };
const CONCEPT_STATE_KEY: Record<string, string> = { mastered: "stats.concepts.state.mastered", "in-progress": "stats.concepts.state.inProgress", unlocked: "stats.concepts.state.unlocked", locked: "stats.concepts.state.locked" };

/** Decks with prerequisites on: each concept, needs first, with how much of it is mastered. */
export function Concepts({ deck }: { deck: string }) {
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

/** Cards on schedulers other than FSRS, one row each: they have no memory model, so they're counted apart. */
export function Schedulers({ list }: { list: StatsScheduler[] }) {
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
export function Skills({ deck }: { deck: string }) {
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
