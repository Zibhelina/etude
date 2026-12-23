// A kanban board: columns of cards you drag around, like Trello. The same component draws the board open on its
// own and inside a page's portal (compact). A card opens as a sheet over the board, and its body is a real page
// (the Notebook's editor), so it can hold to-dos (they show as n/m on the card), equations, code, canvases or
// study cards. The board is plain data (KanbanBoard); whoever shows it keeps it and saves it.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlignLeft, Archive, CalendarDays, Check, CheckSquare, Layers, MoreHorizontal, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { KANBAN_COLORS, type KanbanBoard, type KanbanCard, type KanbanColor, type KanbanColumn, type KanbanLabel, type NoteDoc } from "@/lib/api";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { playSound } from "@/lib/sounds";
import { cssZoom } from "@/lib/pane-zoom";
import { cn } from "@/lib/utils";
import { fmtDate, t as tr, useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence, useRetainedValue, type PresenceResult } from "@/lib/motion-presence";
import type { NoteLinkOptions } from "./note-link";
import { KANBAN_CHANGED, clearLatestBoard, kanbanChanged, latestBoard, markBoardSaved, syncLatestBoard } from "./kanban-events";

export { KANBAN_CHANGED, clearLatestBoard, kanbanChanged, latestBoard, markBoardSaved, syncLatestBoard };

export type CardEditorProps = {
  doc: NoteDoc;
  onChange(doc: NoteDoc): void;
  links: NoteLinkOptions;
  page: { id: string; title: string };
  editable?: boolean;
};

export const kanbanId = () => (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/-/g, "").slice(0, 8);
const nowIso = () => new Date().toISOString();
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export const COLOR_NAME: Record<KanbanColor, string> = { grey: "Grey", red: "Red", orange: "Orange", gold: "Gold", green: "Green", teal: "Teal", blue: "Blue", purple: "Purple", pink: "Pink" };
export const colorVar = (c: KanbanColor | null | undefined) => `var(--kb-${c ?? "grey"})`;

// ---------------------------------------------------------------- small helpers

const today = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
};
/** A due day as a short word and how it reads: late, today/tomorrow, or done. */
export function dueInfo(due: string | null, done: boolean): { text: string; tone: "" | "soon" | "late" | "ok" } | null {
  if (!due) return null;
  const [y, m, d] = due.split("-").map(Number);
  const day = new Date(y, m - 1, d);
  const diff = Math.round((day.getTime() - today().getTime()) / 864e5);
  const text = diff === 0 ? tr("notes.editor.kanban.due.today") : diff === 1 ? tr("notes.editor.kanban.due.tomorrow") : diff === -1 ? tr("notes.editor.kanban.due.yesterday") : fmtDate(day, { month: "short", day: "numeric", ...(day.getFullYear() !== today().getFullYear() ? { year: "numeric" } : {}) });
  return { text, tone: done ? "ok" : diff < 0 ? "late" : diff <= 1 ? "soon" : "" };
}
type DocMeta = { todos: { all: number; done: number }; hasBody: boolean; hasStudy: boolean; searchText: string };
const docMetaCache = new WeakMap<object, DocMeta>();

function docMeta(doc: NoteDoc | undefined): DocMeta {
  if (!doc || typeof doc !== "object") {
    return { todos: { all: 0, done: 0 }, hasBody: false, hasStudy: false, searchText: "" };
  }
  const hit = docMetaCache.get(doc);
  if (hit) return hit;
  let all = 0;
  let done = 0;
  let hasStudy = false;
  const parts: string[] = [];
  const walk = (n: any) => {
    if (!n || typeof n !== "object") return;
    if (n.type === "taskItem") {
      all++;
      if (n.attrs?.checked) done++;
    } else if (n.type === "noteCards") {
      hasStudy = true;
    }
    if (typeof n.text === "string") parts.push(n.text);
    if (Array.isArray(n.content)) {
      for (let i = 0; i < n.content.length; i++) walk(n.content[i]);
    }
  };
  walk(doc);
  const c = (doc as any)?.content as any[] | undefined;
  const hasBodyVal = !!c && c.some((b) => b.type !== "taskList" && (b.type !== "paragraph" || (b.content?.length ?? 0) > 0));
  const meta: DocMeta = { todos: { all, done }, hasBody: hasBodyVal, hasStudy, searchText: parts.join(" ").toLowerCase() };
  docMetaCache.set(doc, meta);
  return meta;
}

/** The to-dos on a card's page: how many, how many ticked. */
export function todosOf(doc: NoteDoc | undefined): { all: number; done: number } {
  return docMeta(doc).todos;
}
const hasBody = (doc: NoteDoc | undefined) => docMeta(doc).hasBody;
const hasStudy = (doc: NoteDoc | undefined) => docMeta(doc).hasStudy;
const colOfCard = (b: KanbanBoard, id: string) => b.columns.find((c) => c.cards.includes(id)) ?? null;
const clone = (b: KanbanBoard): KanbanBoard => ({ ...b, columns: b.columns.map((c) => ({ ...c, cards: [...c.cards] })), cards: { ...b.cards }, labels: [...b.labels], archived: [...b.archived] });

/** Moves a card to `col` at `index` (in the column without the card). */
function placed(b: KanbanBoard, id: string, col: string, index: number): KanbanBoard {
  const n = clone(b);
  for (const c of n.columns) c.cards = c.cards.filter((k) => k !== id);
  const to = n.columns.find((c) => c.id === col);
  if (to) to.cards.splice(Math.max(0, Math.min(index, to.cards.length)), 0, id);
  return n;
}
function placedCol(b: KanbanBoard, id: string, index: number): KanbanBoard {
  const n = clone(b);
  const c = n.columns.find((x) => x.id === id);
  if (!c) return n;
  n.columns = n.columns.filter((x) => x.id !== id);
  n.columns.splice(Math.max(0, Math.min(index, n.columns.length)), 0, c);
  return n;
}

/** Undo only the archived items, leaving subsequent edits and manual restores alone. */
export function restoreArchive(board: KanbanBoard, column: KanbanColumn, index: number, cardId?: string): KanbanBoard {
  const target = board.columns.find((c) => c.id === column.id);
  if (cardId ? !target || !board.archived.includes(cardId) : !!target) return board;
  const next = clone(board);
  if (cardId) {
    const cards = next.columns.find((c) => c.id === column.id)!.cards;
    cards.splice(column.cards.indexOf(cardId), 0, cardId);
  } else {
    const cards = column.cards.filter((id) => board.archived.includes(id));
    next.columns.splice(index, 0, { ...column, cards });
  }
  next.archived = next.archived.filter((id) => cardId ? id !== cardId : !column.cards.includes(id));
  return next;
}

export interface KanbanFilter {
  q: string;
  labels: Set<string>;
  due: boolean;
}
export const noFilter = (f?: KanbanFilter | null) => !f || (!f.q && !f.labels.size && !f.due);
function matches(b: KanbanBoard, card: KanbanCard, f: KanbanFilter | null | undefined, done: boolean): boolean {
  if (noFilter(f)) return true;
  const q = f!.q.trim().toLowerCase();
  if (q && !card.title.toLowerCase().includes(q) && !docMeta(card.doc).searchText.includes(q)) return false;
  if (f!.labels.size && !card.labels.some((l) => f!.labels.has(l))) return false;
  if (f!.due) {
    const d = dueInfo(card.due, done);
    if (!d || done || (d.tone !== "late" && d.tone !== "soon")) return false;
  }
  return true;
}

// ---------------------------------------------------------------- the card on the board

const CardFace = memo(function CardFace({ card, labels, done, ph, hidden, onOpen, stamp }: { card: KanbanCard; labels: Map<string, KanbanLabel>; done: boolean; ph?: boolean; hidden?: boolean; onOpen(): void; stamp?: boolean }) {
  const { t } = useI18n();
  const d = dueInfo(card.due, done);
  const todos = todosOf(card.doc);
  const ls = card.labels.map((l) => labels.get(l)).filter(Boolean) as KanbanLabel[];
  return (
    <article
      className={cn("kb-card", done && "is-done", card.cover && "has-cover", ph && "is-ph", hidden && "is-hidden", stamp && "is-stamp")}
      data-kc={card.id}
      tabIndex={0}
      role="button"
      aria-label={card.title || t("notes.editor.kanban.untitledCard")}
      onClick={onOpen}
    >
      {card.cover && <div className="kb-cover" style={{ ["--kc" as any]: colorVar(card.cover) }} />}
      {ls.length > 0 && (
        <div className="kb-labels">
          {ls.map((l) => (
            <span key={l.id} className="kb-label" style={{ ["--kc" as any]: colorVar(l.color) }}>{l.name || t(`notes.editor.kanban.color.${l.color}`)}</span>
          ))}
        </div>
      )}
      <div className="kb-title">{card.title || <span className="kb-untitled">{t("notes.editor.kanban.untitledCard")}</span>}</div>
      {(d || todos.all > 0 || hasBody(card.doc) || hasStudy(card.doc)) && (
        <div className="kb-badges">
          {d && <span className={cn("kb-badge kb-due", d.tone && `is-${d.tone}`)}><CalendarDays />{d.text}</span>}
          {todos.all > 0 && <span className={cn("kb-badge", todos.done === todos.all && "is-ok")}><CheckSquare />{todos.done}/{todos.all}</span>}
          {hasBody(card.doc) && <span className="kb-badge" title={t("notes.editor.kanban.hasNotes")}><AlignLeft /></span>}
          {hasStudy(card.doc) && <span className="kb-badge" title={t("notes.editor.kanban.studyCardsInside")}><Layers /></span>}
        </div>
      )}
      <span className="kb-stamp" aria-hidden><Check /></span>
    </article>
  );
});

// ---------------------------------------------------------------- inline add

function AddCard({ onAdd, onClose, autoFocus }: { onAdd(title: string): void; onClose(): void; autoFocus?: boolean }) {
  const { t } = useI18n();
  const [v, setV] = useState("");
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (autoFocus !== false) ta.current?.focus({ preventScroll: false });
  }, []);
  const add = () => {
    const t = v.trim();
    if (!t) return ta.current?.focus();
    onAdd(t);
    setV("");
    ta.current?.focus();
  };
  return (
    <div className="kb-addf" onPointerDown={(e) => e.stopPropagation()}>
      <textarea
        ref={ta}
        value={v}
        rows={2}
        placeholder={t("notes.editor.kanban.addCardPlaceholder")}
        spellCheck={false}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) (e.preventDefault(), add());
          else if (e.key === "Escape") (e.preventDefault(), e.stopPropagation(), onClose());
        }}
        onBlur={() => !v.trim() && setTimeout(onClose, 120)}
      />
      <div className="kb-addf-row">
        <button type="button" className="kb-btn" onMouseDown={(e) => e.preventDefault()} onClick={add}>{t("notes.editor.kanban.addCard")}</button>
        <button type="button" className="kb-btn is-ghost" onClick={onClose}>{t("notes.editor.common.cancel")}</button>
        <span className="kb-key">Enter ↵</span>
      </div>
    </div>
  );
}

function AddColumn({ onAdd }: { onAdd(name: string): void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState("");
  const inp = useRef<HTMLInputElement>(null);
  useEffect(() => void (open && inp.current?.focus()), [open]);
  if (!open)
    return (
      <button type="button" className="kb-addcol" onClick={() => setOpen(true)}>
        <Plus className="size-4" /> {t("notes.editor.kanban.addColumn")}
      </button>
    );
  const add = () => {
    const trimmed = v.trim();
    if (!trimmed) return inp.current?.focus();
    onAdd(trimmed);
    setV("");
    inp.current?.focus();
  };
  return (
    <div className="kb-addcolf" onPointerDown={(e) => e.stopPropagation()}>
      <input
        ref={inp}
        value={v}
        placeholder={t("notes.editor.kanban.columnNamePlaceholder")}
        spellCheck={false}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) (e.preventDefault(), add());
          else if (e.key === "Escape") (e.preventDefault(), e.stopPropagation(), setOpen(false));
        }}
        onBlur={() => !v.trim() && setTimeout(() => setOpen(false), 120)}
      />
      <div className="kb-addf-row">
        <button type="button" className="kb-btn" onMouseDown={(e) => e.preventDefault()} onClick={add}>{t("notes.editor.kanban.addColumn")}</button>
        <button type="button" className="kb-btn is-ghost" onClick={() => setOpen(false)}>{t("notes.editor.common.cancel")}</button>
        <span className="kb-key">Enter ↵</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- a column's menu

function ColumnMenu({ col, onPatch, onSort, onArchive, onRename }: { col: KanbanColumn; onPatch(p: Partial<KanbanColumn>): void; onSort(): void; onArchive(): void; onRename(): void }) {
  const { t, fmtNumber } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className={cn("kb-icon kb-colmenu", open && "is-open")} aria-label={t("notes.editor.kanban.columnOptionsAria")} onPointerDown={(e) => e.stopPropagation()}>
          <MoreHorizontal className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="kb-pop w-[268px] p-1.5">
        <div className="kb-pop-label">{t("notes.editor.kanban.limit")}</div>
        <div className="kb-stepper">
          <button type="button" aria-label={t("notes.editor.kanban.fewerAria")} onClick={() => onPatch({ limit: col.limit && col.limit > 1 ? col.limit - 1 : null })}>−</button>
          <span>{col.limit ? t("notes.editor.kanban.limitCards", { count: col.limit, n: fmtNumber(col.limit) }) : t("notes.editor.kanban.noLimit")}</span>
          <button type="button" aria-label={t("notes.editor.kanban.moreAria")} onClick={() => onPatch({ limit: Math.min(999, (col.limit ?? 0) + 1) })}>+</button>
        </div>
        <div className="kb-pop-label">{t("notes.editor.kanban.colour")}</div>
        <div className="kb-swatches">
          {KANBAN_COLORS.map((c) => {
            const label = t(`notes.editor.kanban.color.${c}`);
            return <button key={c} type="button" aria-label={label} title={label} className={cn("kb-swatch", col.color === c && "is-on")} style={{ ["--kc" as any]: colorVar(c) }} onClick={() => onPatch({ color: c })} />;
          })}
        </div>
        <div className="kb-pop-sep" />
        <button type="button" className="kb-pop-item" onClick={() => onPatch({ done: !col.done })}>
          <Check className="size-4" /> <span className="flex-1">{t("notes.editor.kanban.cardsHereDone")}</span>
          <span className={cn("kb-toggle", col.done && "is-on")} />
        </button>
        <button type="button" className="kb-pop-item" onClick={() => (setOpen(false), onRename())}>{t("notes.editor.kanban.rename")} <span className="kb-key ml-auto">{t("notes.editor.kanban.doubleClickHint")}</span></button>
        <button type="button" className="kb-pop-item" onClick={() => (setOpen(false), onSort())}>{t("notes.editor.kanban.sortByDueDate")}</button>
        <button type="button" className="kb-pop-item is-danger" onClick={() => (setOpen(false), onArchive())}><Archive className="size-4" /> {t("notes.editor.kanban.archiveColumn")}</button>
      </PopoverContent>
    </Popover>
  );
}

// ---------------------------------------------------------------- the board

export interface KanbanViewProps {
  boardId: string;
  boardTitle: string;
  board: KanbanBoard;
  onChange(b: KanbanBoard): void;
  links: NoteLinkOptions;
  /** Inside a page's portal: narrower columns, the page scrolls around it. */
  compact?: boolean;
  filter?: KanbanFilter | null;
  /** The first column's "Add card" opens at once (a board just made). */
  startAdding?: boolean;
  /** Shared with you as view only: cards open to read, nothing moves or changes. */
  readOnly?: boolean;
  /** Renders the rich NoteEditor inside an open CardSheet (injected to avoid a module cycle). */
  renderEditor?(props: CardEditorProps): ReactNode;
}

type Drag = { kind: "card" | "col"; id: string; from: string | null; to: string | null; index: number; done: boolean };

export function KanbanView({ boardId, boardTitle, board, onChange, links, compact, filter, startAdding, readOnly, renderEditor }: KanbanViewProps) {
  const { t, fmtNumber } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const [adding, setAdding] = useState<string | null>(!readOnly && startAdding && board.columns[0] ? board.columns[0].id : null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [stamp, setStamp] = useState<string | null>(null);
  const boardRef = useRef(board);
  boardRef.current = board;
  const change = useRef(onChange);
  // View only: nothing a click does here reaches the board (the card sheet included).
  change.current = readOnly ? () => {} : onChange;
  useEffect(() => {
    if (readOnly) {
      setAdding(null);
      setRenaming(null);
    }
  }, [readOnly]);
  const labels = useMemo(() => new Map(board.labels.map((l) => [l.id, l])), [board.labels]);
  const filtering = !noFilter(filter);

  // What's drawn: the board, with the dragged card or column where it would land.
  const shown = useMemo(() => {
    if (!drag || drag.to === null) return board;
    return drag.kind === "card" ? placed(board, drag.id, drag.to, drag.index) : placedCol(board, drag.id, drag.index);
  }, [board, drag]);

  // FLIP: cards and columns glide to their new places when the drag moves the gap.
  const before = useRef<Map<string, DOMRect> | null>(null);
  const snapshot = () => {
    const m = new Map<string, DOMRect>();
    root.current?.querySelectorAll<HTMLElement>("[data-kc],[data-kcol]").forEach((el) => {
      el.getAnimations().forEach((a) => a.cancel());
      m.set((el.dataset.kc ? "c:" + el.dataset.kc : "l:" + el.dataset.kcol)!, el.getBoundingClientRect());
    });
    before.current = m;
  };
  useLayoutEffect(() => {
    const m = before.current;
    before.current = null;
    if (!m || reduced()) return;
    root.current?.querySelectorAll<HTMLElement>("[data-kc],[data-kcol]").forEach((el) => {
      const a = m.get((el.dataset.kc ? "c:" + el.dataset.kc : "l:" + el.dataset.kcol)!);
      if (!a) return;
      const b = el.getBoundingClientRect();
      const z = cssZoom(el) || 1;
      const dx = (a.left - b.left) / z;
      const dy = (a.top - b.top) / z;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 200, easing: "cubic-bezier(.2,.8,.2,1)" });
    });
  });
  const geomCacheRef = useRef<{
    rootRect: DOMRect;
    cols: { el: HTMLElement; id: string; rect: DOMRect; cards: { id: string; midY: number }[] }[];
  } | null>(null);
  const invalidateGeom = useCallback(() => {
    geomCacheRef.current = null;
  }, []);
  const setDragGlide = (d: Drag | null) => {
    invalidateGeom();
    snapshot();
    dragRef.current = d;
    setDrag(d);
  };

  // ---- dragging with the pointer (a long press on touch screens)
  const live = useRef<{ x0: number; y0: number; x: number; y: number; el: HTMLElement; ghost: HTMLElement | null; offX: number; offY: number; timer: number; raf: number; moveRaf: number; started: boolean; kind: "card" | "col"; id: string; touch: boolean } | null>(null);
  const suppressClick = useRef(0);

  const hitTest = useCallback(() => {
    const L = live.current;
    const d = dragRef.current;
    const r = root.current;
    if (!L || !d || !r) return;
    let cache = geomCacheRef.current;
    if (!cache) {
      const rootRect = r.getBoundingClientRect();
      const colEls = [...r.querySelectorAll<HTMLElement>("[data-kcol]")];
      const cols = colEls.map((c) => {
        const rect = c.getBoundingClientRect();
        const cardEls = [...c.querySelectorAll<HTMLElement>("[data-kc]")];
        const cards: { id: string; midY: number }[] = [];
        for (let i = 0; i < cardEls.length; i++) {
          const k = cardEls[i];
          if (k.dataset.kc === d.id || k.classList.contains("is-hidden")) continue;
          const cr = k.getBoundingClientRect();
          cards.push({ id: k.dataset.kc!, midY: cr.top + cr.height / 2 });
        }
        return { el: c, id: c.dataset.kcol!, rect, cards };
      });
      cache = { rootRect, cols };
      geomCacheRef.current = cache;
    }
    const br = cache.rootRect;
    if (L.y < br.top - 90 || L.y > br.bottom + 90) return;
    const cols = cache.cols;
    if (d.kind === "card") {
      let best: (typeof cols)[number] | null = null;
      let bd = Infinity;
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i];
        const dx = L.x < c.rect.left ? c.rect.left - L.x : L.x > c.rect.right ? L.x - c.rect.right : 0;
        if (dx < bd) (bd = dx), (best = c);
      }
      if (!best) return;
      const colId = best.id;
      const cards = best.cards;
      let index = cards.length;
      for (let i = 0; i < cards.length; i++) {
        if (L.y < cards[i].midY) {
          index = i;
          break;
        }
      }
      // Index among every card of the column (hidden ones too), without the dragged one.
      const col = boardRef.current.columns.find((c) => c.id === colId);
      if (!col) return;
      const without = col.cards.filter((k) => k !== d.id);
      const realIndex = index >= cards.length ? without.length : without.indexOf(cards[index].id);
      if (d.to === colId && d.index === realIndex) return;
      setDragGlide({ ...d, to: colId, index: realIndex, done: col.done });
    } else {
      const others = cols.filter((c) => c.id !== d.id);
      let index = others.length;
      for (let i = 0; i < others.length; i++) {
        const cr = others[i].rect;
        if (L.x < cr.left + cr.width / 2) {
          index = i;
          break;
        }
      }
      if (d.index === index && d.to !== null) return;
      setDragGlide({ ...d, to: "", index });
    }
  }, [invalidateGeom]);

  const scrollParent = (el: HTMLElement | null): HTMLElement | null => {
    for (let p = el?.parentElement; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (/(auto|scroll)/.test(s.overflowY) && p.scrollHeight > p.clientHeight) return p;
    }
    return null;
  };

  const tick = useCallback(() => {
    const L = live.current;
    const r = root.current;
    if (!L || !L.started || !r) return;
    const br = r.getBoundingClientRect();
    const edge = 60;
    let moved = false;
    if (L.x < br.left + edge && r.scrollLeft > 0) (r.scrollLeft -= 14), (moved = true);
    else if (L.x > br.right - edge && r.scrollLeft < r.scrollWidth - r.clientWidth) (r.scrollLeft += 14), (moved = true);
    if (dragRef.current?.kind === "card") {
      const list = r.querySelector<HTMLElement>(`[data-kcol="${dragRef.current.to ?? dragRef.current.from}"] .kb-list`);
      if (list) {
        const lr = list.getBoundingClientRect();
        if (L.y < lr.top + 40 && list.scrollTop > 0) (list.scrollTop -= 10), (moved = true);
        else if (L.y > lr.bottom - 40 && list.scrollTop < list.scrollHeight - list.clientHeight) (list.scrollTop += 10), (moved = true);
      }
      const page = scrollParent(r);
      if (page) {
        const pr = page.getBoundingClientRect();
        if (L.y < pr.top + 50) (page.scrollTop -= 12), (moved = true);
        else if (L.y > pr.bottom - 50) (page.scrollTop += 12), (moved = true);
      }
    }
    if (moved) {
      invalidateGeom();
      hitTest();
    }
    L.raf = requestAnimationFrame(tick);
  }, [hitTest, invalidateGeom]);

  const place = () => {
    const L = live.current!;
    if (L.ghost) L.ghost.style.transform = `translate3d(${L.x - L.offX}px, ${L.y - L.offY}px, 0)`;
  };

  const begin = () => {
    const L = live.current!;
    const r = L.el.getBoundingClientRect();
    const z = cssZoom(L.el) || 1;
    L.offX = L.x0 - r.left;
    L.offY = L.y0 - r.top;
    const g = L.el.cloneNode(true) as HTMLElement;
    g.classList.add("kb-ghost");
    g.removeAttribute("data-kc");
    g.removeAttribute("data-kcol");
    g.style.width = `${r.width / z}px`;
    if (L.kind === "col") g.style.height = `${r.height / z}px`;
    if (z !== 1) g.style.zoom = String(z);
    // The ghost lives on the body so nothing clips it; it keeps the board's colours through the class it copies.
    const host = document.createElement("div");
    host.className = "kb-ghost-host";
    host.appendChild(g);
    document.body.appendChild(host);
    L.ghost = host;
    const tilt = `rotate(${L.kind === "col" ? 1.6 : 2.5}deg) scale(${L.kind === "col" ? 1 : 1.03})`;
    g.style.transform = tilt;
    L.started = true;
    const col = L.kind === "card" ? colOfCard(boardRef.current, L.id) : null;
    const d: Drag = { kind: L.kind, id: L.id, from: col?.id ?? null, to: null, index: 0, done: !!col?.done };
    dragRef.current = d;
    setDrag(d);
    setAdding(null);
    document.body.classList.add("kb-dragging");
    place();
    if (!reduced()) g.animate([{ transform: "none" }, { transform: tilt }], { duration: 130, easing: "ease-out" });
    hitTest();
    L.raf = requestAnimationFrame(tick);
  };

  const dropAnim = useRef<{ timer: number; host: HTMLElement; finish: () => void } | null>(null);
  const finish = (cancel = false, silent = false) => {
    const L = live.current;
    live.current = null;
    if (!L) return;
    clearTimeout(L.timer);
    cancelAnimationFrame(L.raf);
    cancelAnimationFrame(L.moveRaf);
    invalidateGeom();
    if (!L.started) return;
    suppressClick.current = Date.now();
    document.body.classList.remove("kb-dragging");
    const d = dragRef.current;
    const host = L.ghost;
    dragRef.current = null;
    if (!silent) setDrag(null);
    // Persist the drop before animating. Closing the tab can cancel the animation.
    if (d && !cancel && !silent && d.to !== null) {
      const was = d.kind === "card" ? colOfCard(boardRef.current, d.id) : null;
      const next = d.kind === "card" ? placed(boardRef.current, d.id, d.to, d.index) : placedCol(boardRef.current, d.id, d.index);
      if (d.kind === "card") {
        const nowCol = next.columns.find((c) => c.id === d.to);
        if (nowCol?.done && !was?.done) {
          setStamp(d.id);
          playSound("tick");
          setTimeout(() => setStamp((s) => (s === d.id ? null : s)), 900);
        }
        if (next.cards[d.id]) next.cards[d.id] = { ...next.cards[d.id], updated: nowIso() };
      }
      boardRef.current = next;
      change.current(next);
      if (L.touch === false && document.activeElement?.closest?.("[data-kc]")) requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-kc="${d.id}"]`)?.focus({ preventScroll: true }));
    }
    const end = () => {
      if (dropAnim.current?.host === host) dropAnim.current = null;
      host?.remove();
    };
    const target = d && root.current?.querySelector<HTMLElement>(d.kind === "card" ? `[data-kc="${d.id}"]` : `[data-kcol="${d.id}"]`);
    if (!host || !target || reduced() || cancel || silent) return end();
    const t = target.getBoundingClientRect();
    const g = host.firstElementChild as HTMLElement;
    g.getAnimations().forEach((a) => a.cancel());
    host.style.transition = "transform 170ms cubic-bezier(.2,.8,.2,1)";
    host.style.transform = `translate(${t.left}px, ${t.top}px)`;
    g.style.transition = "transform 170ms cubic-bezier(.2,.8,.2,1)";
    g.style.transform = "none";
    const timer = window.setTimeout(end, 175);
    dropAnim.current = { timer, host, finish: end };
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const L = live.current;
      if (!L) return;
      L.x = e.clientX;
      L.y = e.clientY;
      const dist = Math.hypot(L.x - L.x0, L.y - L.y0);
      if (!L.started) {
        if (L.touch) {
          if (dist > 8) (clearTimeout(L.timer), (live.current = null));
          return;
        }
        if (dist < 5) return;
        begin();
      }
      e.preventDefault();
      if (!L.moveRaf) {
        L.moveRaf = requestAnimationFrame(() => {
          const cur = live.current;
          if (!cur) return;
          cur.moveRaf = 0;
          if (!cur.started) return;
          place();
          hitTest();
        });
      }
    };
    const up = (e: PointerEvent) => {
      const L = live.current;
      if (L?.started && (L.moveRaf || e.clientX !== L.x || e.clientY !== L.y)) {
        L.x = e.clientX;
        L.y = e.clientY;
        hitTest();
      }
      finishRef.current();
    };
    const cancel = () => finishRef.current(true);
    const touch = (e: TouchEvent) => live.current?.started && e.preventDefault();
    const key = (e: KeyboardEvent) => e.key === "Escape" && live.current?.started && (e.preventDefault(), finishRef.current(true));
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("touchmove", touch, { passive: false });
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("touchmove", touch);
      window.removeEventListener("keydown", key, true);
      finishRef.current(true, true);
      if (dropAnim.current) {
        clearTimeout(dropAnim.current.timer);
        dropAnim.current.host.remove();
        dropAnim.current = null;
      }
      document.body.classList.remove("kb-dragging");
    };
  }, [hitTest]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || filtering || readOnly) return;
    // Remove the previous ghost before a consecutive drag.
    if (dropAnim.current) {
      const anim = dropAnim.current;
      dropAnim.current = null;
      clearTimeout(anim.timer);
      anim.finish();
    }
    const t = e.target as HTMLElement;
    // Only controls inside the board count (the page around a portal is itself contenteditable).
    const ctl = t.closest("button, input, textarea, select, [contenteditable=true], .kb-addf, .kb-addcolf");
    if (ctl && root.current?.contains(ctl)) return;
    const card = t.closest<HTMLElement>("[data-kc]");
    const head = !card && t.closest<HTMLElement>(".kb-colhead");
    const el = card ?? (head ? head.closest<HTMLElement>("[data-kcol]") : null);
    if (!el) return;
    const touch = e.pointerType === "touch";
    live.current = { x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, el, ghost: null, offX: 0, offY: 0, timer: 0, raf: 0, moveRaf: 0, started: false, kind: card ? "card" : "col", id: card ? card.dataset.kc! : el.dataset.kcol!, touch };
    if (touch) live.current.timer = window.setTimeout(() => live.current && !live.current.started && begin(), 260);
  };

  // ---- edits
  const commit = (b: KanbanBoard) => change.current(b);
  const patchCol = (id: string, p: Partial<KanbanColumn>) => commit({ ...board, columns: board.columns.map((c) => (c.id === id ? { ...c, ...p } : c)) });
  const addCard = (colId: string, title: string) => {
    const id = kanbanId();
    const t = nowIso();
    commit({ ...board, cards: { ...board.cards, [id]: { id, title, labels: [], due: null, cover: null, doc: { type: "doc", content: [] }, created: t, updated: t } }, columns: board.columns.map((c) => (c.id === colId ? { ...c, cards: [...c.cards, id] } : c)) });
    playSound("tick", { gain: 0.35 });
    requestAnimationFrame(() => {
      const l = root.current?.querySelector<HTMLElement>(`[data-kcol="${colId}"] .kb-list`);
      if (l) l.scrollTop = l.scrollHeight;
    });
  };
  const addColumn = (name: string) => {
    commit({ ...board, columns: [...board.columns, { id: kanbanId(), name, color: KANBAN_COLORS[(board.columns.length + 1) % KANBAN_COLORS.length], limit: null, done: false, cards: [] }] });
    requestAnimationFrame(() => root.current && (root.current.scrollLeft = root.current.scrollWidth));
  };
  const undoArchive = (before: KanbanBoard, column: KanbanColumn, cardId?: string) => {
    const current = latestBoard(boardId) ?? boardRef.current;
    const next = restoreArchive(current, column, before.columns.indexOf(column), cardId);
    if (next !== current) commit(next);
  };
  const archiveColumn = (id: string) => {
    const col = board.columns.find((c) => c.id === id);
    if (!col) return;
    commit({ ...board, columns: board.columns.filter((c) => c.id !== id), archived: [...col.cards, ...board.archived] });
    toast(t("notes.editor.kanban.archivedColumnToast", { name: col.name || t("notes.editor.common.untitled"), count: col.cards.length, n: fmtNumber(col.cards.length) }), { action: { label: t("notes.editor.common.undo"), onClick: () => undoArchive(board, col) } });
  };
  const sortColumn = (id: string) => {
    snapshot();
    commit({ ...board, columns: board.columns.map((c) => (c.id === id ? { ...c, cards: [...c.cards].sort((a, b) => (board.cards[a]?.due ?? "9999") .localeCompare(board.cards[b]?.due ?? "9999")) } : c)) });
  };

  // ---- the keyboard on a focused card: arrows move between cards, Ctrl/⌘+arrows move the card
  const onKeyDown = (e: React.KeyboardEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-kc]");
    if (!el || e.target !== el) return;
    const id = el.dataset.kc!;
    if (e.key === "Enter" || e.key === " ") return void (e.preventDefault(), (byKey.current = true), setOpen(id));
    const dir = (({ ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" }) as Record<string, "up" | "down" | "left" | "right">)[e.key];
    if (!dir) return;
    e.preventDefault();
    const cols = board.columns;
    const ci = cols.findIndex((c) => c.cards.includes(id));
    if (ci < 0) return;
    const vis = (c: KanbanColumn) => c.cards.filter((k) => matches(board, board.cards[k], filter, c.done));
    const list = vis(cols[ci]);
    const i = list.indexOf(id);
    if (e.ctrlKey || e.metaKey) {
      if (filtering || readOnly) return;
      const all = cols[ci].cards;
      const ai = all.indexOf(id);
      let next: KanbanBoard | null = null;
      if (dir === "up" && ai > 0) next = placed(board, id, cols[ci].id, ai - 1);
      else if (dir === "down" && ai < all.length - 1) next = placed(board, id, cols[ci].id, ai + 1);
      else if ((dir === "left" && ci > 0) || (dir === "right" && ci < cols.length - 1)) {
        const to = cols[ci + (dir === "left" ? -1 : 1)];
        next = placed(board, id, to.id, Math.min(ai, to.cards.length));
        if (to.done && !cols[ci].done) {
          setStamp(id);
          playSound("tick");
          setTimeout(() => setStamp((s) => (s === id ? null : s)), 900);
        }
      }
      if (next) {
        snapshot();
        commit(next);
        requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-kc="${id}"]`)?.focus({ preventScroll: false }));
      }
      return;
    }
    let target: string | undefined;
    if (dir === "up") target = list[i - 1];
    else if (dir === "down") target = list[i + 1];
    else {
      for (let j = ci + (dir === "left" ? -1 : 1); j >= 0 && j < cols.length; j += dir === "left" ? -1 : 1) {
        const v = vis(cols[j]);
        if (v.length) {
          target = v[Math.min(i, v.length - 1)];
          break;
        }
      }
    }
    if (target) {
      const t = root.current?.querySelector<HTMLElement>(`[data-kc="${target}"]`);
      t?.focus({ preventScroll: true });
      t?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  };

  const byKey = useRef(false);
  const openCard = useCallback((id: string) => {
    if (Date.now() - suppressClick.current < 120) return;
    byKey.current = false;
    setOpen(id);
  }, []);

  const activeCard = open ? board.cards[open] ?? null : null;
  const liveSheet = open && activeCard ? { cardId: open, card: activeCard, col: colOfCard(board, open), board } : null;
  const sheetPresence = usePresence(Boolean(liveSheet), EXIT_MS.modal);
  const shownSheet = useRetainedValue(liveSheet, sheetPresence.mounted);

  return (
    <>
      <div ref={root} className={cn("kb-board", compact && "is-compact", filtering && "is-filtered", drag && "is-dragging", readOnly && "is-readonly")} onPointerDown={onPointerDown} onKeyDown={onKeyDown} onDragStart={(e) => e.preventDefault()} data-board={boardId}>
        {shown.columns.map((col) => {
          const n = col.cards.length;
          const isPh = drag?.kind === "col" && drag.id === col.id && drag.to !== null;
          return (
            <section key={col.id} className={cn("kb-col", isPh && "is-ph")} data-kcol={col.id} style={{ ["--kc" as any]: colorVar(col.color) }}>
              <header className="kb-colhead" onDoubleClick={(e) => !readOnly && !(e.target as HTMLElement).closest("button") && setRenaming(col.id)}>
                <span className="kb-dot" />
                {!readOnly && renaming === col.id ? (
                  <input
                    className="kb-colname-in"
                    defaultValue={col.name}
                    autoFocus
                    spellCheck={false}
                    onFocus={(e) => e.currentTarget.select()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.preventDefault(), (e.currentTarget as HTMLInputElement).blur());
                      else if (e.key === "Escape") (e.preventDefault(), e.stopPropagation(), setRenaming(null));
                    }}
                    onBlur={(e) => {
                      const v = e.currentTarget.value.trim();
                      setRenaming(null);
                      if (v && v !== col.name) patchCol(col.id, { name: v });
                    }}
                  />
                ) : (
                  <span className="kb-colname">{col.name || t("notes.editor.common.untitled")}</span>
                )}
                <span className={cn("kb-count", col.limit && n > col.limit && "is-over")} title={col.limit ? t("notes.editor.kanban.limitTitle", { n: fmtNumber(col.limit) }) : undefined}>{col.limit ? `${n}/${col.limit}` : n}</span>
                {col.done && <span className="kb-donemark" title={t("notes.editor.kanban.doneColumnTitle")}><Check /></span>}
                <span className="flex-1" />
                {!readOnly && <ColumnMenu col={col} onPatch={(p) => patchCol(col.id, p)} onSort={() => sortColumn(col.id)} onArchive={() => archiveColumn(col.id)} onRename={() => setRenaming(col.id)} />}
              </header>
              <div className="kb-list">
                {col.cards.map((k) => {
                  const card = shown.cards[k];
                  if (!card) return null;
                  return <CardFace key={k} card={card} labels={labels} done={col.done} ph={drag?.kind === "card" && drag.id === k && drag.to !== null} hidden={!matches(shown, card, filter, col.done)} stamp={stamp === k} onOpen={() => openCard(k)} />;
                })}
              </div>
              {!readOnly && (adding === col.id ? (
                <AddCard onAdd={(t) => addCard(col.id, t)} onClose={() => setAdding((a) => (a === col.id ? null : a))} />
              ) : (
                <button type="button" className="kb-add" onClick={() => setAdding(col.id)}>
                  <Plus className="size-4" /> {t("notes.editor.kanban.addCard")}
                </button>
              ))}
            </section>
          );
        })}
        {!readOnly && <AddColumn onAdd={addColumn} />}
      </div>
      {sheetPresence.mounted && shownSheet && (
        <CardSheet
          key={shownSheet.cardId}
          open={Boolean(liveSheet)}
          presence={sheetPresence}
          board={shownSheet.board}
          card={shownSheet.card}
          col={shownSheet.col}
          boardId={boardId}
          boardTitle={boardTitle}
          cardId={shownSheet.cardId}
          links={links}
          readOnly={readOnly}
          renderEditor={renderEditor}
          onChange={commit}
          undoArchive={undoArchive}
          onClose={() => {
            const id = open;
            setOpen(null);
            // Back on the card when it was opened from the keyboard, so the arrows go on from there.
            if (byKey.current && id) requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-kc="${id}"]`)?.focus({ preventScroll: true }));
          }}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------- the card, open

function LabelPicker({ board, card, onBoard, readOnly }: { board: KanbanBoard; card: KanbanCard; onBoard(b: KanbanBoard): void; readOnly?: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [col, setCol] = useState<KanbanColor>(KANBAN_COLORS[(board.labels.length + 1) % KANBAN_COLORS.length]);
  const toggle = (id: string) => {
    if (readOnly) return;
    const has = card.labels.includes(id);
    onBoard({ ...board, cards: { ...board.cards, [card.id]: { ...card, labels: has ? card.labels.filter((l) => l !== id) : [...card.labels, id], updated: nowIso() } } });
  };
  const create = () => {
    if (readOnly) return;
    const n = name.trim();
    if (!n) return;
    const l: KanbanLabel = { id: kanbanId(), name: n, color: col };
    onBoard({ ...board, labels: [...board.labels, l], cards: { ...board.cards, [card.id]: { ...card, labels: [...card.labels, l.id], updated: nowIso() } } });
    setName("");
    setCol(KANBAN_COLORS[(board.labels.length + 2) % KANBAN_COLORS.length]);
  };
  const remove = (id: string) => {
    if (readOnly) return;
    const cards = Object.fromEntries(Object.entries(board.cards).map(([k, c]) => [k, c.labels.includes(id) ? { ...c, labels: c.labels.filter((x) => x !== id) } : c]));
    onBoard({ ...board, labels: board.labels.filter((l) => l.id !== id), cards });
  };
  return (
    <div className="kb-lrow">
      {board.labels.map((l) => (
        <button key={l.id} type="button" disabled={readOnly} className={cn("kb-chip", card.labels.includes(l.id) && "is-on")} style={{ ["--kc" as any]: colorVar(l.color) }} onClick={() => toggle(l.id)}>
          {l.name || t(`notes.editor.kanban.color.${l.color}`)}
        </button>
      ))}
      {!readOnly && <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button type="button" className="kb-chip is-add" aria-label={t("notes.editor.kanban.labels")}><Plus className="size-3.5" />{board.labels.length ? null : <> {t("notes.editor.kanban.label")}</>}</button>
        </PopoverTrigger>
        <PopoverContent align="start" className="kb-pop w-64 p-2">
          <div className="kb-pop-label">{t("notes.editor.kanban.newLabel")}</div>
          <input
            className="kb-pop-input"
            value={name}
            placeholder={t("notes.editor.kanban.labelNamePlaceholder")}
            spellCheck={false}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), create())}
          />
          <div className="kb-swatches mt-2">
            {KANBAN_COLORS.map((c) => {
              const label = t(`notes.editor.kanban.color.${c}`);
              return <button key={c} type="button" aria-label={label} title={label} className={cn("kb-swatch", col === c && "is-on")} style={{ ["--kc" as any]: colorVar(c) }} onClick={() => setCol(c)} />;
            })}
          </div>
          <button type="button" className="kb-btn mt-2 w-full justify-center" disabled={!name.trim()} onClick={create}>{t("notes.editor.kanban.addLabel")}</button>
          {board.labels.length > 0 && (
            <>
              <div className="kb-pop-sep" />
              <div className="kb-pop-label">{t("notes.editor.kanban.onThisBoard")}</div>
              {board.labels.map((l) => (
                <div key={l.id} className="kb-pop-item is-static">
                  <span className="kb-swatch is-small" style={{ ["--kc" as any]: colorVar(l.color) }} />
                  <span className="flex-1 truncate">{l.name || t(`notes.editor.kanban.color.${l.color}`)}</span>
                  <button type="button" className="kb-icon" aria-label={t("notes.editor.kanban.deleteLabelAria", { name: l.name })} title={t("notes.editor.kanban.deleteLabelTitle")} onClick={() => remove(l.id)}><X className="size-3.5" /></button>
                </div>
              ))}
            </>
          )}
        </PopoverContent>
      </Popover>}
    </div>
  );
}

function CardSheet({
  open,
  presence,
  board,
  card,
  col,
  boardId,
  boardTitle,
  cardId,
  links,
  readOnly,
  renderEditor,
  onChange,
  undoArchive,
  onClose,
}: {
  open: boolean;
  presence: PresenceResult;
  board: KanbanBoard;
  card: KanbanCard;
  col: KanbanColumn | null;
  boardId: string;
  boardTitle: string;
  cardId: string;
  links: NoteLinkOptions;
  readOnly?: boolean;
  renderEditor?(props: CardEditorProps): ReactNode;
  onChange(b: KanbanBoard): void;
  undoArchive(before: KanbanBoard, column: KanbanColumn, cardId: string): void;
  onClose(): void;
}) {
  const { t, fmtNumber } = useI18n();
  const [title, setTitle] = useState(card.title);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const boardRef = useRef(board);
  boardRef.current = board;
  const change = useRef(onChange);
  change.current = readOnly ? () => {} : onChange;
  const patch = useCallback((p: Partial<KanbanCard>) => {
    if (readOnly || !open) return;
    const b = boardRef.current;
    const c = b.cards[cardId];
    if (!c) return;
    change.current({ ...b, cards: { ...b.cards, [cardId]: { ...c, ...p, updated: nowIso() } } });
  }, [cardId, readOnly, open]);
  useLayoutEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = "0";
    el.style.height = `${el.scrollHeight}px`;
  }, [title]);
  useEffect(() => {
    if (!open) return;
    if (!card.title && !readOnly) titleRef.current?.focus();
    // Esc closes the card, unless a menu is open over it (the slash menu, a label or colour menu): that closes first.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.body.classList.contains("note-image-lightbox-open") || document.querySelector(".note-slash-host:not([data-closing]), [data-radix-popper-content-wrapper]")) return;
      e.preventDefault();
      e.stopPropagation();
      closeRef.current();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [open, readOnly]);
  const saveTitle = () => {
    if (readOnly || !open) return;
    const t = title.replace(/\s+/g, " ").trim();
    setTitle(t);
    if (t !== card.title) patch({ title: t });
  };
  const close = () => {
    if (!open) return;
    saveTitle();
    onClose();
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  const d = dueInfo(card.due, !!col?.done);
  const todos = todosOf(card.doc);
  const moveTo = (id: string) => {
    if (readOnly || !open) return;
    const b = boardRef.current;
    const to = b.columns.find((c) => c.id === id);
    if (!to) return;
    const next = placed(b, cardId, id, to.cards.filter((k) => k !== cardId).length);
    if (next.cards[cardId]) next.cards[cardId] = { ...next.cards[cardId], updated: nowIso() };
    change.current(next);
    if (to.done && !col?.done) playSound("tick");
  };
  const archive = () => {
    if (readOnly || !open) return;
    const prev = boardRef.current;
    const b = clone(prev);
    for (const c of b.columns) c.cards = c.cards.filter((k) => k !== cardId);
    b.archived = [cardId, ...b.archived.filter((k) => k !== cardId)];
    change.current(b);
    onClose();
    toast(t("notes.editor.kanban.cardArchivedToast"), { action: { label: t("notes.editor.common.undo"), onClick: () => col && undoArchive(prev, col, cardId) } });
  };
  const page = useMemo(() => ({ id: boardId, title: boardTitle }), [boardId, boardTitle]);
  const onDoc = useCallback((doc: NoteDoc) => patch({ doc }), [patch]);
  const colSelect = (
    <select key="col" disabled={readOnly} value={col?.id ?? ""} onChange={(e) => moveTo(e.target.value)} aria-label={t("notes.editor.kanban.columnAria")}>
      {!col && <option value="">{t("notes.editor.kanban.archiveOption")}</option>}
      {board.columns.map((c) => (
        <option key={c.id} value={c.id}>{c.name || t("notes.editor.common.untitled")}</option>
      ))}
    </select>
  );
  const boardSpan = <span key="board" className="truncate">{boardTitle || t("notes.editor.kanban.untitledBoard")}</span>;
  const locationParts = t("notes.editor.kanban.sheetLocation", { column: "\0COL\0", board: "\0BOARD\0" }).split(/(\0COL\0|\0BOARD\0)/);
  const { onAnimationEnd, ...scrimAttrs } = presence.props;
  return createPortal(
    <div className="kb-scrim" {...scrimAttrs} onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="kb-sheet" onAnimationEnd={onAnimationEnd} role="dialog" aria-label={card.title || t("notes.editor.kanban.cardAria")}>
        {card.cover && <div className="kb-sheet-cover" style={{ ["--kc" as any]: colorVar(card.cover) }} />}
        <div className="kb-sheet-head">
          <textarea
            ref={titleRef}
            className="kb-sheet-title"
            readOnly={readOnly}
            value={title}
            rows={1}
            placeholder={t("notes.editor.kanban.cardTitlePlaceholder")}
            spellCheck={false}
            onChange={(e) => {
              if (readOnly || !open) return;
              setTitle(e.target.value);
              patch({ title: e.target.value });
            }}
            onBlur={saveTitle}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), saveTitle(), (e.currentTarget as HTMLTextAreaElement).blur())}
          />
          <button type="button" className="kb-icon" aria-label={t("notes.editor.common.closeEsc", { key: "Esc" })} title={t("notes.editor.common.closeEsc", { key: "Esc" })} onClick={close}><X className="size-4" /></button>
        </div>
        <div className="kb-sheet-sub">
          {locationParts.map((part, i) => (part === "\0COL\0" ? colSelect : part === "\0BOARD\0" ? boardSpan : part ? <span key={i}>{part}</span> : null))}
        </div>
        <div className="kb-sheet-body">
          <div className="kb-props">
            <span className="kb-prop">{t("notes.editor.kanban.labels")}</span>
            <LabelPicker board={board} card={card} readOnly={readOnly} onBoard={(b) => change.current(b)} />
            <span className="kb-prop">{t("notes.editor.kanban.dueLabel")}</span>
            <div className="kb-due-row">
              <input type="date" disabled={readOnly} value={card.due ?? ""} onChange={(e) => patch({ due: e.target.value || null })} aria-label={t("notes.editor.kanban.dueDateAria")} />
              {d && (d.tone || col?.done) && <span className={cn("kb-badge kb-due", d.tone && `is-${d.tone}`)}>{col?.done ? t("notes.editor.kanban.doneStatus") : d.tone === "late" ? t("notes.editor.kanban.lateStatus") : d.text}</span>}
              {!readOnly && card.due && <button type="button" className="kb-link" onClick={() => patch({ due: null })}>{t("notes.editor.common.clear")}</button>}
            </div>
            <span className="kb-prop">{t("notes.editor.kanban.coverLabel")}</span>
            <div className="kb-swatches">
              <button type="button" disabled={readOnly} aria-label={t("notes.editor.kanban.noCoverAria")} title={t("notes.editor.kanban.noneTitle")} className={cn("kb-swatch is-none", !card.cover && "is-on")} onClick={() => patch({ cover: null })} />
              {KANBAN_COLORS.map((c) => {
                const label = t(`notes.editor.kanban.color.${c}`);
                return <button key={c} type="button" disabled={readOnly} aria-label={label} title={label} className={cn("kb-swatch", card.cover === c && "is-on")} style={{ ["--kc" as any]: colorVar(c) }} onClick={() => patch({ cover: c })} />;
              })}
            </div>
          </div>
          {todos.all > 0 && (
            <div className="kb-progress" aria-label={t("notes.editor.kanban.todosProgressAria", { count: todos.all, done: fmtNumber(todos.done), total: fmtNumber(todos.all) })}>
              <span className={cn("kb-progress-n", todos.done === todos.all && "is-ok")}>{todos.done}/{todos.all}</span>
              <span className="kb-progress-bar"><i style={{ transform: `scaleX(${todos.all ? Math.max(0, Math.min(1, todos.done / todos.all)) : 0})` }} /></span>
            </div>
          )}
          <div className="kb-sheet-page note-body">
            {renderEditor?.({ doc: card.doc, onChange: onDoc, links, page, editable: !readOnly })}
          </div>
        </div>
        <div className="kb-sheet-foot">
          {!readOnly && <button type="button" className="kb-btn is-ghost" onClick={archive}><Archive className="size-4" /> {t("notes.editor.kanban.archive")}</button>}
          <span className="flex-1" />
          <span className="kb-key">{t("notes.editor.kanban.sheetFootHint", { bracket: "[]", slash: "/to-do", key: "Esc" })}</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Archived cards, to bring back (the board's ⋯ menu). */
export function ArchivedList({ board, onChange }: { board: KanbanBoard; onChange(b: KanbanBoard): void }) {
  const { t } = useI18n();
  if (!board.archived.length) return <div className="px-2 py-3 text-[13px] text-muted-foreground">{t("notes.editor.kanban.nothingArchived")}</div>;
  return (
    <div className="kb-archived">
      {board.archived.map((k) => {
        const c = board.cards[k];
        if (!c) return null;
        return (
          <div key={k} className="kb-pop-item is-static">
            <span className="flex-1 truncate">{c.title || t("notes.editor.kanban.untitledCard")}</span>
            <button
              type="button"
              className="kb-link"
              disabled={!board.columns.length}
              onClick={() => {
                const b = clone(board);
                b.archived = b.archived.filter((x) => x !== k);
                b.columns[0].cards.push(k);
                onChange(b);
              }}
            >
              {t("notes.editor.kanban.restore")}
            </button>
          </div>
        );
      })}
    </div>
  );
}
