// Agenda: what's coming and what's late, from the decks' exam deadlines and the due days of kanban cards.
// Read-only: a row opens the deck or the board it comes from.
import { useEffect, useState } from "react";
import { ChevronRight, Download } from "lucide-react";
import { toast } from "sonner";
import { EmptyState, Page, PageHeader, Section } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { agendaDay, groupAgenda } from "@/lib/agenda";
import { api, type Agenda, type AgendaItem } from "@/lib/api";
import { usePhone } from "@/lib/phone";
import { navigate } from "@/lib/router";
import { etudeFetch } from "@/lib/transport";
import { cn } from "@/lib/utils";

type Filter = "all" | "exam" | "task";
const FILTERS: [Filter, string][] = [["all", "All"], ["exam", "Exams"], ["task", "Tasks"]];
const plural = (n: number, w: string) => `${n.toLocaleString("en-US")} ${w}${n === 1 ? "" : "s"}`;
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

// Fetched rather than linked, so the server's token goes with it and the serverless builds answer it.
async function exportIcs(past: boolean, filter: Filter) {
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
    toast.error(`Couldn't export: ${(e as Error).message}`);
  }
}

export function AgendaPage() {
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
        title="Agenda"
        description="What's coming and what's late."
        actions={
          <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!groups.length} onClick={() => void exportIcs(past, filter)} title="Download as a calendar file (.ics)">
            <Download className="size-4" />Export
          </Button>
        }
      />
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <ToggleGroup type="single" variant="outline" size="sm" value={filter} onValueChange={(v) => v && setFilter(v as Filter)} aria-label="Show">
          {FILTERS.map(([v, label]) => <ToggleGroupItem key={v} value={v}>{label}</ToggleGroupItem>)}
        </ToggleGroup>
        {filter !== "task" && (
          <label className="flex min-h-9 items-center gap-2 text-sm text-muted-foreground">
            <Switch checked={past} onCheckedChange={setPast} />
            Show past exams
          </label>
        )}
      </div>
      {error && !agenda && <div className="rounded-xl border px-6 py-12 text-center text-sm text-muted-foreground">{error}</div>}
      {!agenda && !error && (
        <div className="flex flex-col gap-4" aria-busy>
          <div className="h-32 animate-pulse rounded-xl bg-muted" />
          <div className="h-48 animate-pulse rounded-xl bg-muted" />
        </div>
      )}
      {agenda && !groups.length && (
        <EmptyState title={filter === "exam" ? "No exams to show" : filter === "task" ? "No tasks to show" : "Nothing on the agenda"}>
          Dates come from a deck's options (Exam deadline) and from the due dates of kanban cards.
        </EmptyState>
      )}
      {agenda && groups.length > 0 && (
        <div className="flex flex-col gap-6">
          {groups.map((g) => (
            <Section key={g.id} title={g.title} tone={g.id === "overdue" ? "danger" : undefined} divided>
              {g.items.map((i) => (
                <Row key={i.kind === "exam" ? `exam:${i.deck}` : `task:${i.noteId}:${i.cardId}`} item={i} day={agendaDay(i.date, agenda.today)} onClick={open(i)} />
              ))}
            </Section>
          ))}
        </div>
      )}
    </Page>
  );
}

function Row({ item, day, onClick }: { item: AgendaItem; day: string; onClick?: () => void }) {
  const detail = item.kind === "exam" ? `${time(item.at)} · ${plural(item.cards, "card")}, ${item.unseen.toLocaleString("en-US")} new` : `${item.board} · ${item.column}`;
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      {...(onClick ? { type: "button" as const, onClick } : {})}
      className={cn("flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left sm:px-5", onClick && "outline-ring transition-colors hover:bg-accent/40 focus-visible:outline-2 focus-visible:-outline-offset-2")}
    >
      <span className="tabular w-24 shrink-0 text-[13px] text-muted-foreground">{day}</span>
      <span className="w-10 shrink-0 text-xs font-semibold text-muted-foreground">{item.kind === "exam" ? "Exam" : "Task"}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium" title={item.kind === "exam" ? item.deck : item.title}>{item.title}</span>
        <span className="block truncate text-[13px] text-muted-foreground">{detail}</span>
      </span>
      {onClick && <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
    </Tag>
  );
}
