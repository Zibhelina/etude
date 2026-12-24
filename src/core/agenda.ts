// The agenda: what's coming and what's late, from what the collection already holds (deck exam deadlines and the
// due days of kanban cards and database rows). Pure: the engine reads the rows, this turns them into dated items. Days are local.
import { deckParts, parse } from "./util.ts";
import type { DatabaseDoc } from "./database.ts";

export type AgendaItem =
  | { kind: "exam"; date: string; at: string; title: string; deck: string; cards: number; unseen: number }
  | { kind: "task"; date: string; title: string; noteId: string; board: string; column: string; cardId: string; propertyId?: string; end?: string };

export interface Agenda {
  /** The local day, YYYY-MM-DD. */
  today: string;
  items: AgendaItem[];
}

/** An active deck, with its subdecks' cards counted in. */
export interface AgendaDeck {
  name: string;
  cards: number;
  unseen: number;
  /** The deadline that applies to it, its own or inherited. */
  deadline?: string | null;
  /** Whether the deck (or its preset) sets that deadline itself. */
  own: boolean;
}

/** A kanban board as stored: `scene` is its JSON, not checked. */
export interface AgendaBoard {
  id: string;
  title: string;
  scene: string | null;
}

export const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** A YYYY-MM-DD that's on the calendar (not the 30th of February). */
function isDay(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  return localDay(new Date(y, m - 1, d)) === v;
}

/** One item per exam: a subdeck on the same deadline as its parent is part of it. `decks` come parents first. */
function exams(decks: AgendaDeck[]): Extract<AgendaItem, { kind: "exam" }>[] {
  const out: Extract<AgendaItem, { kind: "exam" }>[] = [];
  const covered = new Map<string, number>();
  for (const d of decks) {
    const at = typeof d.deadline === "string" ? new Date(d.deadline).getTime() : NaN;
    if (Number.isNaN(at)) continue;
    const parts = deckParts(d.name);
    if (covered.get(parts.slice(0, -1).join("::")) !== at) {
      if (!d.cards && !d.own) continue;
      out.push({ kind: "exam", date: localDay(new Date(at)), at: new Date(at).toISOString(), title: parts.at(-1)!, deck: d.name, cards: d.cards, unseen: d.unseen });
    }
    covered.set(d.name, at);
  }
  return out;
}

/** A row can have several dates. Preserve the row id for navigation and distinguish each date by property. */
export function databaseTasks(board: Pick<AgendaBoard, "id" | "title">, d: DatabaseDoc): Extract<AgendaItem, { kind: "task" }>[] {
  if (!Array.isArray(d.rows) || !Array.isArray(d.properties)) return [];
  const dates = d.properties.filter((p) => p?.type === "date" && p.showInAgenda !== false);
  const title = d.properties.find((p) => p?.type === "title");
  const status = d.properties.filter((p) => p?.type === "status" && Array.isArray(p.options));
  const doneBoxes = d.properties.filter((p) => p?.type === "checkbox" && (p.id === "done" || /^(?:done|complete|completed)$/i.test(String(p.name ?? "").trim())));
  const out: Extract<AgendaItem, { kind: "task" }>[] = [];
  if (!title || !dates.length) return out;
  for (const r of d.rows) {
    if (!r?.props || r.archived || typeof r.id !== "string") continue;
    if (status.some((p) => p.options!.some((o) => o?.group === "complete" && o.id === r.props[p.id]))) continue;
    if (doneBoxes.some((p) => r.props[p.id] === true)) continue;
    for (const p of dates) {
      const v = r.props[p.id];
      if (!v || typeof v !== "object" || Array.isArray(v) || "state" in v || typeof v.start !== "string") continue;
      const date = v.start.slice(0, 10);
      const end = typeof v.end === "string" ? v.end.slice(0, 10) : undefined;
      if (!isDay(date)) continue;
      out.push({
        kind: "task", date, ...(isDay(end) && { end }), title: String(r.props[title.id] || "Untitled"),
        noteId: board.id, board: board.title || "Untitled database", column: String(p.name), cardId: r.id, propertyId: p.id,
      });
    }
  }
  return out;
}

/** A kanban board as it was saved, before any checks. */
interface BoardScene {
  type?: "kanban";
  columns?: ({ name?: unknown; done?: unknown; cards?: unknown } | null)[];
  cards?: Record<string, { title?: unknown; due?: unknown } | null>;
  archived?: unknown;
}

/** The cards with a due day in the board's open columns. A board that can't be read gives none. */
function tasks(board: AgendaBoard): Extract<AgendaItem, { kind: "task" }>[] {
  const b = parse<BoardScene | DatabaseDoc | null>(board.scene, null);
  if (b?.type === "database") return databaseTasks(board, b);
  if (!b || !Array.isArray(b.columns) || !b.cards || typeof b.cards !== "object") return [];
  const seen = new Set<unknown>(Array.isArray(b.archived) ? b.archived : []);
  const out: Extract<AgendaItem, { kind: "task" }>[] = [];
  const name = (v: unknown, fallback: string) => (typeof v === "string" && v.trim() ? v : fallback);
  for (const col of b.columns) {
    if (!col || col.done || !Array.isArray(col.cards)) continue;
    for (const id of col.cards) {
      if (typeof id !== "string" || seen.has(id) || !Object.hasOwn(b.cards, id)) continue;
      seen.add(id);
      const card = b.cards[id];
      if (!card || !isDay(card.due)) continue;
      out.push({ kind: "task", date: card.due, title: name(card.title, "Untitled"), noteId: board.id, board: name(board.title, "Untitled board"), column: name(col.name, "Untitled"), cardId: id });
    }
  }
  return out;
}

const key = (i: AgendaItem) => [i.date, i.title, i.kind, i.kind === "exam" ? i.deck : i.noteId, i.kind === "exam" ? "" : i.cardId];

function compare(a: AgendaItem, b: AgendaItem): number {
  const ka = key(a), kb = key(b);
  for (let i = 0; i < ka.length; i++) {
    const c = ka[i].localeCompare(kb[i], "en");
    if (c) return c;
  }
  return 0;
}

/** Every item by day, then title. Exams that have started are left out unless `past`; late tasks always show. */
export function buildAgenda(input: { now: Date; decks: AgendaDeck[]; boards: AgendaBoard[]; localTasks?: ReturnType<typeof databaseTasks>; past?: boolean }): Agenda {
  const t = input.now.getTime();
  const items: AgendaItem[] = [...exams(input.decks).filter((x) => input.past || new Date(x.at).getTime() > t), ...input.boards.flatMap(tasks), ...(input.localTasks ?? [])];
  return { today: localDay(input.now), items: items.sort(compare) };
}
