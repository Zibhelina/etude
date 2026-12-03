// How the Agenda page lays out what /api/agenda lists. No imports, so the tests can load it.

export type AgendaGroupId = "overdue" | "today" | "week" | "later" | "past";
export const AGENDA_GROUPS: [AgendaGroupId, string][] = [["overdue", "Overdue"], ["today", "Today"], ["week", "Next 7 days"], ["later", "Later"], ["past", "Past"]];

/** A YYYY-MM-DD as a local date (`new Date(s)` would read it as UTC). */
const local = (s: string, add = 0) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d + add);
};
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * The items under their headings, empty ones left out. An exam whose time has come is past (never overdue), and
 * shows only with `showPast`; only tasks can be overdue.
 */
export function groupAgenda<T extends { kind: "exam" | "task"; date: string; at?: string }>(items: T[], today: string, now: number, showPast: boolean): { id: AgendaGroupId; title: string; items: T[] }[] {
  const week = key(local(today, 7));
  const of = (i: T): AgendaGroupId => {
    if (i.kind === "exam" && new Date(i.at!).getTime() <= now) return "past";
    if (i.date < today) return i.kind === "task" ? "overdue" : "today";
    return i.date === today ? "today" : i.date <= week ? "week" : "later";
  };
  return AGENDA_GROUPS.filter(([id]) => id !== "past" || showPast)
    .map(([id, title]) => ({ id, title, items: items.filter((i) => of(i) === id) }))
    .filter((g) => g.items.length);
}

/** "Thu 3 Dec", with the year when it isn't today's. */
export function agendaDay(date: string, today: string, locale = "en-US"): string {
  const d = local(date);
  const tag = locale === "en-XA" ? "en-US" : locale;
  const includeYear = date.slice(0, 4) !== today.slice(0, 4);
  if (!/^en(?:-|$)/i.test(tag)) {
    return new Intl.DateTimeFormat(tag, { weekday: "short", day: "numeric", month: "short", ...(includeYear ? { year: "numeric" } : {}) }).format(d);
  }
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(tag, o).format(d);
  return `${part({ weekday: "short" })} ${d.getDate()} ${part({ month: "short" })}${includeYear ? ` ${d.getFullYear()}` : ""}`;
}
