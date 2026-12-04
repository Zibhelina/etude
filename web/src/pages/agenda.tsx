// Agenda: what's coming and what's late, from the decks' exam deadlines and the due days of kanban cards.
// Read-only: a row opens the deck or the board it comes from.
import { useEffect, useState } from "react";
import { ChevronRight, Download } from "lucide-react";
import { toast } from "sonner";
import { EmptyState, Page, PageHeader, Section } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { agendaDay, groupAgenda, type AgendaGroupId } from "@/lib/agenda";
import { api, type Agenda, type AgendaItem } from "@/lib/api";
import { usePhone } from "@/lib/phone";
import { navigate } from "@/lib/router";
import { etudeFetch } from "@/lib/transport";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";

type Filter = "all" | "exam" | "task";
const FILTERS: [Filter, string][] = [
  ["all", "decks.common.all"],
  ["exam", "decks.agenda.filterExams"],
  ["task", "decks.agenda.filterTasks"],
];
const GROUP_KEYS: Record<AgendaGroupId, string> = {
  overdue: "decks.agenda.groupOverdue",
  today: "decks.agenda.groupToday",
  week: "decks.agenda.groupWeek",
  later: "decks.agenda.groupLater",
  past: "decks.agenda.groupPast",
};

// Fetched rather than linked, so the server's token goes with it and the serverless builds answer it.
async function exportIcs(past: boolean, filter: Filter, t: (key: string, params?: Record<string, string | number>) => string) {
  try {
    const res = await etudeFetch(api.agendaIcsUrl(past, filter === "all" ? undefined : filter));
    if (!res.ok) throw new Error(res.statusText);
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = "etude-agenda.ics";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) {
    toast.error(t("decks.agenda.exportError", { message: (e as Error).message }));
  }
}

export function AgendaPage() {
  const { t, locale } = useI18n();
  const phone = usePhone();
  const [agenda, setAgenda] = useState<Agenda | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [past, setPast] = useState(false);

  useEffect(() => {
    let live = true;
    const load = () =>
      api
        .agenda(past)
        .then((a) => {
          if (!live) return;
          setAgenda(a);
          setError(null);
        })
        .catch((e) => {
          if (!live) return;
          setError((e as Error).message);
          toast.error((e as Error).message);
        });
    void load();
    window.addEventListener("focus", load);
    return () => {
      live = false;
      window.removeEventListener("focus", load);
    };
  }, [past]);

  const shown = agenda?.items.filter((i) => filter === "all" || i.kind === filter) ?? [];
  const groups = agenda ? groupAgenda(shown, agenda.today, Date.now(), past) : [];
  // The Notebook isn't on phones, so a task there has nowhere to open.
  const open = (i: AgendaItem) =>
    i.kind === "exam" ? () => navigate(`/deck?name=${encodeURIComponent(i.deck)}`) : phone ? undefined : () => navigate(`/notes?id=${encodeURIComponent(i.noteId)}`);

  return (
    <Page>
      <PageHeader
        title={t("decks.agenda.title")}
        description={t("decks.agenda.description")}
        actions={
          <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!groups.length} onClick={() => void exportIcs(past, filter, t)} title={t("decks.agenda.exportTitle")}>
            <Download className="size-4" />{t("decks.agenda.export")}
          </Button>
        }
      />
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <ToggleGroup type="single" variant="outline" size="sm" value={filter} onValueChange={(v) => v && setFilter(v as Filter)} aria-label={t("decks.agenda.filterAria")}>
          {FILTERS.map(([v, key]) => <ToggleGroupItem key={v} value={v}>{t(key)}</ToggleGroupItem>)}
        </ToggleGroup>
        {filter !== "task" && (
          <label className="flex min-h-9 items-center gap-2 text-sm text-muted-foreground">
            <Switch checked={past} onCheckedChange={setPast} />
            {t("decks.agenda.showPastExams")}
          </label>
        )}
      </div>
      {error && !agenda && <div className="rounded-[22px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] px-6 py-12 text-center text-sm text-muted-foreground">{error}</div>}
      {!agenda && !error && (
        <div className="flex flex-col gap-4" aria-busy>
          <div className="et-shimmer h-32 rounded-[22px]" />
          <div className="et-shimmer h-48 rounded-[22px]" />
        </div>
      )}
      {agenda && !groups.length && (
        <EmptyState title={filter === "exam" ? t("decks.agenda.emptyExams") : filter === "task" ? t("decks.agenda.emptyTasks") : t("decks.agenda.emptyAll")}>
          {t("decks.agenda.emptyBody")}
        </EmptyState>
      )}
      {agenda && groups.length > 0 && (
        <div className="flex flex-col gap-6">
          {groups.map((g) => (
            <Section key={g.id} title={t(GROUP_KEYS[g.id])} tone={g.id === "overdue" ? "danger" : undefined} divided>
              {g.items.map((i) => (
                <Row key={i.kind === "exam" ? `exam:${i.deck}` : `task:${i.noteId}:${i.cardId}`} item={i} day={agendaDay(i.date, agenda.today, locale)} onClick={open(i)} />
              ))}
            </Section>
          ))}
        </div>
      )}
    </Page>
  );
}

function Row({ item, day, onClick }: { item: AgendaItem; day: string; onClick?: () => void }) {
  const { t, fmtNumber, fmtTime } = useI18n();
  const detail =
    item.kind === "exam"
      ? t("decks.agenda.examDetail", {
          time: fmtTime(item.at, { hour: "numeric", minute: "2-digit" }),
          cards: t("decks.common.cardsCount", { count: item.cards, n: fmtNumber(item.cards) }),
          unseen: fmtNumber(item.unseen),
        })
      : `${item.board} · ${item.column}`;
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      {...(onClick ? { type: "button" as const, onClick } : {})}
      className={cn("flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left sm:px-5", onClick && "outline-ring transition-colors hover:bg-foreground/[0.04] focus-visible:outline-2 focus-visible:-outline-offset-2")}
    >
      <span className="tabular w-24 shrink-0 text-[13px] text-muted-foreground">{day}</span>
      <span className="w-10 shrink-0 text-xs font-semibold text-muted-foreground">{item.kind === "exam" ? t("decks.agenda.kindExam") : t("decks.agenda.kindTask")}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium" title={item.kind === "exam" ? item.deck : item.title}>{item.title}</span>
        <span className="block truncate text-[13px] text-muted-foreground">{detail}</span>
      </span>
      {onClick && <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
    </Tag>
  );
}
