// Browse: every card in an open, sortable table; the picked card opens beside it behind a single hairline.
// Phones show a list, then the card as its own page. An empty library is one page without the table.
import { Action, SearchField, PageTitle } from "@/components/ui/workspace";
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useScreenRefresh } from "@/lib/screen-refresh";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, CalendarSync, ChevronLeft, ChevronRight, CirclePause, Flag, Minus, ListChecks, SlidersHorizontal, SearchX, FolderInput, MoreHorizontal, Pause, Play, Plus, RotateCcw, Tag, Trash2, Upload, X, Archive, ArchiveRestore } from "lucide-react";
import { toast } from "sonner";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { groupItems, ItemEditor, MoveDialog, NewItemDialog, ORDERS, TagDialog, useItemEditor, type ItemRowData } from "@/components/item-editor";
import { daysWords } from "@/components/item-memory";
import { builtinTypeName } from "@/components/type-editor/starter";
import { useImportPicker } from "@/pages/decks";
import { api, relative, type DeckNode, type ItemDetail, type SearchRow, type TypeSummary } from "@/lib/api";
import { DeckIcon } from "@/components/deck-icon";
import { navigate, useLocation, useReplaceRoute } from "@/lib/router";
import { defaultEditorialSkin, skinUrl } from "@/lib/deck-skins";
import { hasPicture } from "@/lib/deck-icons";
import { useEtudeSrc } from "@/lib/local-url";
import { useLongPress, usePhone } from "@/lib/phone";
import { useNarrow } from "@/lib/device";
import { haptic } from "@/lib/haptics";
import { HomeMark } from "@/components/home-primitives";
import { FlashcardsDesktopNav, FlashcardsSubpageNav } from "@/components/flashcards-subpages";
import { PhoneCardInspector, phoneStatusLabel } from "@/components/phone-cards";
import { PhoneDecksTabs } from "@/components/phone-decks";
import { PhoneListSkeleton, PhoneLoadError, PhonePickSheet } from "@/components/phone-decks-sheets";
import { PhoneIconButton, PhoneTitle } from "@/components/phone-shell";
import { cn } from "@/lib/utils";
import { track } from "@/lib/telemetry";
import { useScreenLines } from "@/lib/screen";
import { fmtDateTime, fmtFixedPercent, fmtNumber, useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";
import { startDragResize } from "@/lib/drag-resize";
import "./collection-empty.css";
import "./phone-decks-rework.css";
import "./browse-ui.css";

const PAGE = 200;
const REFRESH_BATCH = 1000;
const DESKTOP_ROW = 66;
const PHONE_ROW = 94;
const VIRTUALIZE_THRESHOLD = 100;
const VIRTUAL_OVERSCAN = 12;


const DAY = 86_400_000;

/** Plain-word filters; each adds one term of the search language. */
const CHIPS = [
  ["due", "editor.filter.due", "is:due"],
  ["new", "editor.filter.new", "is:new"],
  ["learning", "editor.filter.learning", "is:learning"],
  ["missed", "editor.filter.oftenMissed", "prop:lapses>=2"],
  ["today", "editor.filter.missedToday", "rated:1:1"],
  ["suspended", "editor.filter.suspended", "is:suspended"],
] as const;

/** A flag is a plain tag, so it syncs, exports and searches like any other (tag:flagged). */
const FLAG = "flagged";
// These say where a card is in its life, so on desktop they widen each other; the rest narrow.
const STAGES = new Set(["due", "new", "learning"]);
const FLAGGED = ["flagged", "editor.filter.flagged", "tag:flagged"] as const;
const FILTERS = [...CHIPS, FLAGGED];
const chip = (key: string) => FILTERS.find(([k]) => k === key)!;
// The phone rail leads with the everyday filters and ends with the rarer ones.
const RAIL_LEAD = ["due", "new", "flagged", "suspended"].map(chip);
const RAIL_TAIL = ["learning", "missed", "today"].map(chip);

/** Table columns: [key, i18n key, engine sort order, numbers (right-aligned)]. */
const COLS = [
  ["card", "editor.browse.col.card", "title", false],
  ["deck", "editor.browse.col.deck", "deck", false],
  ["type", "editor.browse.col.type", "type", false],
  ["next", "editor.browse.col.next", "due", false],
  ["every", "editor.browse.col.every", "interval", true],
  ["recall", "editor.browse.col.recall", "recall", true],
  ["missed", "editor.browse.col.missed", "lapses", true],
  ["edited", "editor.browse.col.edited", "updated", true],
] as const;
// Deck and type share the prompt's byline. Their sort orders are also in the menu.
const DESCENDING = new Set(["lapses", "difficulty", "updated"]);

const quote = (s: string) => (/[\s()"]/.test(s) ? `"${s.replace(/"/g, "")}"` : s);

/** The words a search looks for in card text (not field:value terms), for highlighting. */
function searchWords(q: string): string[] {
  const out: string[] = [];
  q.replace(/(-?\S+?:"[^"]*"|-?"[^"]*"|\S+)/g, (m) => (out.push(m), m));
  return out
    .filter((t) => !t.startsWith("-") && t !== "OR" && t !== "or" && !/^[a-z]+:/i.test(t))
    .map((t) => t.replace(/^\(+|\)+$/g, "").replace(/^"|"$/g, "").replace(/\*/g, ""))
    .filter((t) => t.length > 1);
}

function Highlight({ text, words }: { text: string; words: string[] }) {
  if (!words.length) return <>{text}</>;
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "ig");
  return <>{text.split(re).map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : <Fragment key={i}>{p}</Fragment>))}</>;
}

function State({ r }: { r: SearchRow }) {
  const { t } = useI18n();
  const left = (new Date(r.due).getTime() - Date.now()) / DAY;
  const kind = r.state === 0 ? "new" : r.state === 2 ? "review" : "learn";
  const label = r.suspended ? t("editor.state.suspended")
    : kind === "new" ? t("editor.state.new")
    : kind === "learn" ? t("editor.state.learning")
    : left > 0 ? t("editor.time.inLower", { duration: daysWords(left) })
    : left > -1 ? t("editor.filter.due")
    : t("editor.time.late", { duration: daysWords(Math.floor(-left)) });
  return (
    <span className="browse-state" title={label}>
      {r.suspended ? <Pause size={11} /> : <HomeMark kind={kind} />}
      <span className="truncate">{label}</span>
    </span>
  );
}

function Recall({ row }: { row: SearchRow }) {
  const value = row.retrievability;
  if (!row.state || value == null) return <span className="browse-none">–</span>;
  return (
    <span className="browse-recall">
      <svg width="58" height="14" viewBox="0 0 58 14" aria-hidden="true">
        <path d="M0 7H58" stroke="currentColor" strokeWidth="12" strokeDasharray="2 3" opacity=".24" />
        <path d={`M0 7H${60 * value}`} stroke="var(--browse-tick)" strokeWidth="12" strokeDasharray="2 3" />
      </svg>
      {fmtFixedPercent(value, 0)}
    </span>
  );
}

function Box({ on, onClick, label }: { on: boolean; onClick(e: React.MouseEvent): void; label: string }) {
  return (
    <button className="browse-check" role="checkbox" aria-checked={on} aria-label={label} onClick={onClick}>
      <span>{on && <Check size={11} strokeWidth={2.5} />}</span>
    </button>
  );
}

const TableRow = memo(function TableRow({ r, typeName, icon, words, active, checked, selecting, dirty, order, phone, onOpen, onToggle }: {
  r: ItemRowData; typeName: string; icon: string | null; words: string[]; active: boolean; checked: boolean;
  selecting: boolean; dirty: boolean; order: string; phone?: boolean; onOpen(id: string): void; onToggle(id: string): void;
}) {
  const { t } = useI18n();
  const parts = r.deck.split("::");
  const { handlers, held } = useLongPress(() => onToggle(r.itemId));
  const prompt = r.title || r.itemId;
  const extra = order === "interval" ? (r.interval ? daysWords(r.interval) : "–")
    : order === "lapses" ? fmtNumber(r.lapses) : null;
  const flagged = r.tags.includes("flagged");
  return (
    <tr data-item-row data-id={r.itemId} data-checked={checked || undefined} aria-current={active || undefined}
      aria-selected={selecting ? checked : active} className={cn("browse-tr", r.suspended && "is-suspended")}
      onClick={(e) => {
        if (held()) return;
        if (selecting || e.metaKey || e.ctrlKey || e.shiftKey) onToggle(r.itemId);
        else onOpen(r.itemId);
      }}>
      <td className="browse-box-col">
        <Box on={checked} label={`${t("editor.common.select")} · ${prompt}`} onClick={(e) => { e.stopPropagation(); onToggle(r.itemId); }} />
      </td>
      <td {...handlers}>
        {phone ? (
          <button type="button" className="browse-entry pdr-browse-entry" title={r.tags.length ? `${prompt}\n${r.tags.join(", ")}` : prompt}>
            <span className="pdr-browse-main">
              <span className="browse-title">
                {dirty && <i className="mr-1.5 inline-block size-2 rounded-full bg-hard" title={t("editor.common.unsavedChanges")} />}
                <Highlight text={prompt} words={words} />
              </span>
              <span className="browse-meta pdr-browse-meta">
                <span className="truncate" title={parts.join(" › ")}>{parts.at(-1)}</span>
                <span className="browse-type truncate" title={typeName}>{typeName}</span>
                {r.faces > 1 && <span className="shrink-0">· {t("editor.common.cardCount", { count: r.faces, n: fmtNumber(r.faces) })}</span>}
              </span>
            </span>
            <span className="pdr-browse-status">
              {flagged && <Flag className="size-3 shrink-0" />}
              <span>{phoneStatusLabel(r, t)}</span>
            </span>
          </button>
        ) : (
          <button type="button" className="browse-entry" title={r.tags.length ? `${prompt}\n${r.tags.join(", ")}` : prompt}>
            <span className="browse-title">
              {dirty && <i className="mr-1.5 inline-block size-2 rounded-full bg-hard" title={t("editor.common.unsavedChanges")} />}
              <Highlight text={prompt} words={words} />
            </span>
            <span className="browse-meta">
              <span className="browse-inline"><State r={r} /></span>
              {icon && <DeckIcon icon={icon} size={15} className="shrink-0" />}
              <span className="truncate" title={parts.join(" › ")}>{parts.at(-1)}</span>
              <span className="browse-type truncate" title={typeName}>{typeName}</span>
              {r.faces > 1 && <span className="shrink-0">{t("editor.common.cardCount", { count: r.faces, n: fmtNumber(r.faces) })}</span>}
              {r.tags.length > 0 && <span className="browse-tags truncate">{r.tags.join(", ")}</span>}
              <span className="browse-inline browse-stat ml-auto">
                {extra ?? (order === "updated" ? relative(r.updated) : r.lapses >= 2 && order !== "recall" ? t("editor.browse.missedTimes", { n: fmtNumber(r.lapses) }) : <Recall row={r} />)}
              </span>
            </span>
          </button>
        )}
      </td>
      <td className="browse-next-col"><State r={r} /></td>
      {extra != null && <td className="browse-extra-col">{extra}</td>}
      <td className="browse-recall-col"><Recall row={r} /></td>
      <td className="browse-edited-col" title={fmtDateTime(r.updated)}>{r.updated && relative(r.updated)}</td>
    </tr>
  );
});

function Blank() {
  return (
    <div className="browse-stock" aria-hidden="true">
      <i /><i />
      <svg viewBox="0 0 126 164" fill="none" stroke="currentColor">
        <rect x="7" y="7" width="112" height="150" rx="10" />
        <rect x="11" y="11" width="104" height="142" rx="8" opacity=".45" />
        <g transform="translate(63 82)">
          {Array.from({ length: 24 }, (_, i) => <ellipse key={i} rx="15" ry="46" transform={`rotate(${i * 7.5})`} opacity=".42" />)}
          <circle r="22" fill="var(--stock)" /><circle r="19" />
          <path d="M-9 0H9M0-9V9" strokeWidth="2" />
        </g>
        <path d="M21 22H40M86 142H105M21 26H29M97 138H105" />
      </svg>
    </div>
  );
}

// ------------------------------------------------------------------ desktop parts

type DeckMap = Map<string, DeckNode>;

/** A deck's own cover or icon, its top deck's, or the editorial cover its name always gets. */
function Cover({ deck, decks, size }: { deck: string; decks: DeckMap; size: number }) {
  const own = decks.get(deck), top = decks.get(deck.split("::")[0]);
  const icon = [own?.icon, top?.icon].find(hasPicture);
  const src = useEtudeSrc(skinUrl(own?.config?.skin ?? top?.config?.skin) ?? (icon ? null : skinUrl(defaultEditorialSkin(deck.split("::")[0]))));
  return (
    <span className="bu-cover" style={{ width: size, height: size }} aria-hidden>
      {src ? <img src={src} alt="" draggable={false} /> : icon ? <DeckIcon icon={icon} size={size} /> : null}
    </span>
  );
}

function DeckPath({ deck }: { deck: string }) {
  const parts = deck.split("::");
  return (
    <span className="bu-path" title={parts.join(" › ")}>
      {parts.length > 1 && <><span>{parts[0]}</span><ChevronRight size={12} aria-hidden /></>}
      <b>{parts.at(-1)}</b>
    </span>
  );
}

function dueWords(r: SearchRow, t: ReturnType<typeof useI18n>["t"]) {
  if (r.suspended) return t("editor.state.suspended");
  if (r.state === 0) return t("editor.state.new");
  const left = (new Date(r.due).getTime() - Date.now()) / DAY;
  return left > 0 ? t("editor.time.inLower", { duration: daysWords(left) }) : left > -1 ? t("editor.filter.due") : t("editor.time.late", { duration: daysWords(Math.floor(-left)) });
}

const tone = (recall: number) => (recall >= 0.9 ? "good" : recall >= 0.8 ? "soft" : "low");

const DeskRow = memo(function DeskRow({ r, typeName, decks, words, active, checked, dirty, order, flagLabels, onOpen, onToggle, onFlag }: {
  r: ItemRowData; typeName: string; decks: DeckMap; words: string[]; active: boolean; checked: boolean; dirty: boolean; order: string;
  flagLabels: readonly [string, string]; onOpen(id: string): void; onToggle(id: string): void; onFlag(id: string, on: boolean): void;
}) {
  const { t } = useI18n();
  const prompt = r.title || r.itemId, tags = r.tags.filter((tag) => tag !== FLAG), flagged = tags.length !== r.tags.length;
  const extra = order === "lapses" ? fmtNumber(r.lapses) : order === "updated" ? r.updated && relative(r.updated) : null;
  return (
    <tr data-item-row data-id={r.itemId} data-checked={checked || undefined} aria-current={active || undefined} aria-selected={checked}
      className={cn("browse-tr", r.suspended && "is-suspended")}
      onClick={(e) => (e.metaKey || e.ctrlKey || e.shiftKey ? onToggle : onOpen)(r.itemId)}>
      <td className="browse-box-col"><Box on={checked} label={`${t("editor.common.select")} · ${prompt}`} onClick={(e) => { e.stopPropagation(); onToggle(r.itemId); }} /></td>
      <td>
        <button type="button" className="browse-entry" title={prompt}>
          <span className="browse-title">
            {dirty && <i className="bu-dirty" title={t("editor.common.unsavedChanges")} />}
            <Highlight text={prompt} words={words} />
          </span>
          <span className="bu-sub">
            <Cover deck={r.deck} decks={decks} size={16} />
            <DeckPath deck={r.deck} />
            {r.faces > 1 && <span className="shrink-0">{t("editor.common.cardCount", { count: r.faces, n: fmtNumber(r.faces) })}</span>}
            {tags.length > 0 && <span className="bu-tags" title={tags.map((tag) => `#${tag}`).join(" ")}>{tags.slice(0, 2).map((tag) => <span key={tag} className="bu-tag">#{tag}</span>)}</span>}
          </span>
        </button>
      </td>
      <td className="bu-type-col"><span title={typeName}>{typeName}</span></td>
      <td className="bu-due-col">{dueWords(r, t)}</td>
      <td className="bu-every-col">{r.state && r.interval ? daysWords(r.interval) : "—"}</td>
      {extra != null && <td className="bu-extra-col" title={order === "updated" ? fmtDateTime(r.updated) : undefined}>{extra}</td>}
      <td className="bu-recall-col">
        {!r.state || r.retrievability == null ? <span className="bu-none">{r.state ? "—" : t("editor.state.new")}</span>
          : <span className="bu-recall"><i data-tone={r.suspended ? undefined : tone(r.retrievability)} />{fmtFixedPercent(r.retrievability, 0)}</span>}
      </td>
      <td className="bu-flag-col">
        <button type="button" className="bu-orb bu-flag" aria-pressed={flagged} aria-label={flagLabels[flagged ? 1 : 0]} title={flagLabels[flagged ? 1 : 0]}
          onClick={(e) => { e.stopPropagation(); onFlag(r.itemId, !flagged); }}><Flag size={14} aria-hidden /></button>
      </td>
    </tr>
  );
});

// FSRS-6: recall t days after a review for stability S. Decay is a trained weight per deck, 0.1542 by default.
const recallAt = (days: number, S: number, decay: number) => (1 + ((0.9 ** (-1 / decay) - 1) * days) / S) ** -decay;

/** The item doesn't carry its deck's decay, but today's recall pins it down. */
function decayOf(S: number, elapsed: number, recall: number) {
  if (elapsed < 0.05 || Math.abs(elapsed - S) / S < 0.02 || recall <= 0 || recall >= 1) return 0.1542;
  let lo = 0.05, hi = 1.5;
  const off = (d: number) => recallAt(elapsed, S, d) - recall;
  if (off(lo) * off(hi) > 0) return 0.1542;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (off(lo) * off(mid) <= 0) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

/** The card's FSRS-6 memory: four figures between hairlines, then recall from the last review onwards. */
function Telemetry({ item }: { item: ItemDetail }) {
  const { t, locale } = useI18n();
  const copy = (english: string, nearest: string) => (locale === "en" ? english : nearest);
  const [face, setFace] = useState(0);
  const card = item.cards[Math.min(face, item.cards.length - 1)];
  if (!card) return null;
  const S = card.stability, R = card.retrievability, studied = card.state !== 0 && card.reps > 0;
  const model = studied && S > 0 && R != null && !!card.last_review;
  const pct = (n: number) => fmtFixedPercent(n, 0);
  const figures: [string, string][] = [
    [model ? daysWords(S) : "—", copy("Stability", t("editor.browse.col.every"))],
    [model ? card.difficulty.toFixed(1) : "—", copy("Difficulty", t("notes.database.initial.difficulty"))],
    [model ? pct(R) : "—", copy("Retrievability", t("editor.browse.col.recall"))],
    [`${fmtNumber(card.reps)} / ${fmtNumber(card.lapses)}`, copy("Reviews / Lapses", `${t("editor.memory.factReviews")} / ${t("editor.browse.col.missed")}`)],
  ];
  let spark = null, note = copy("The memory curve starts after the first review.", t("editor.memory.notStudiedYet"));
  if (studied && !model) note = t("editor.memory.customSchedulerExplain");
  if (model) {
    const elapsed = Math.max(0, (Date.now() - new Date(card.last_review!).getTime()) / DAY), decay = decayOf(S, elapsed, R);
    const span = Math.max(S * 2, elapsed * 1.3), floor = Math.min(0.8, recallAt(span, S, decay) - 0.02);
    const y = (r: number) => ((1 - r) / (1 - floor)) * 48 + 4;
    const line = Array.from({ length: 49 }, (_, i) => `${i ? "L" : "M"}${((400 * i) / 48).toFixed(1)} ${y(recallAt((span * i) / 48, S, decay)).toFixed(2)}`).join("");
    const left = S - elapsed, wait = daysWords(Math.abs(left));
    note = card.suspended ? t("editor.memory.suspendedLabel")
      : left >= 0 ? copy(`Falls to 90% in ${wait}.`, `90% · ${t("editor.time.inLower", { duration: wait })}`) : copy(`Passed 90% ${wait} ago.`, `90% · ${t("editor.time.late", { duration: wait })}`);
    spark = (
      <div className="bu-spark" role="img" aria-label={`${t("editor.browse.col.recall")} ${pct(R)}. ${note}`}>
        <svg viewBox="0 0 400 56" preserveAspectRatio="none" aria-hidden>
          <path className="is-fill" d={`${line}L400 56L0 56Z`} /><path className="is-target" d={`M0 ${y(0.9).toFixed(2)}H400`} /><path className="is-line" d={line} />
        </svg>
        <i style={{ left: `${(elapsed / span) * 100}%`, top: `${(y(R) / 56) * 100}%` }} />
      </div>
    );
  }
  return (
    <section className="bu-memory" aria-label={t("editor.item.tabMemory")}>
      {item.cards.length > 1 && (
        <div className="bu-faces" role="group" aria-label={t("editor.browse.col.card")}>
          {item.cards.map((c, i) => <button key={c.id} type="button" aria-pressed={c === card} onClick={() => setFace(i)}>{c.face || fmtNumber(i + 1)}</button>)}
        </div>
      )}
      <div className="bu-figures">{figures.map(([value, label]) => <div key={label}><strong>{value}</strong><span>{label}</span></div>)}</div>
      {spark}
      <p className="bu-note">{model && <b>{copy(`${pct(R)} now.`, pct(R))} </b>}{note}</p>
    </section>
  );
}

function RowBones() {
  return (
    <div aria-busy className="bu-bones">
      {Array.from({ length: 9 }, (_, i) => (
        <div key={i}>
          <span className="et-shimmer" style={{ width: 16, height: 16, borderRadius: 5 }} />
          <span><span className="et-shimmer" style={{ width: `${[58, 42, 66, 50, 37][i % 5]}%`, height: 14 }} /><span className="et-shimmer" style={{ width: `${[26, 34, 22][i % 3]}%`, height: 11 }} /></span>
          <span className="et-shimmer" style={{ width: 62, height: 12 }} /><span className="et-shimmer" style={{ width: 44, height: 12 }} />
        </div>
      ))}
    </div>
  );
}

export function BrowsePage({ initialQuery, openItem }: { initialQuery: string; openItem: string | null }) {
  const { t, locale } = useI18n();
  // Usage count (only when the person turned usage stats on).
  useEffect(() => track("browse.open"), []);
  const phone = usePhone();
  const tablet = useNarrow(1200);

  const [query, setQuery] = useState(initialQuery);
  const [chips, setChips] = useState<Set<string>>(new Set());
  const [deckF, setDeckF] = useState("");
  const [typeF, setTypeF] = useState("");
  const [tagF, setTagF] = useState("");
  const [picker, setPicker] = useState<null | "deck" | "tag" | "type" | "sort">(null);
  const [order, setOrder] = useState("relevance");
  const [reverse, setReverse] = useState(false);
  const [rows, setRows] = useState<SearchRow[]>([]);
  const [total, setTotal] = useState(0);
  const [resultQuery, setResultQuery] = useState<string | null>(null);
  const [onlyArchived, setOnlyArchived] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(openItem);
  const [cursor, setCursor] = useState<string | null>(openItem);
  const [dirtyId, setDirtyId] = useState<string | null>(null);
  const { editorRef, requestExit } = useItemEditor();
  const [selecting, setSelecting] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [decks, setDecks] = useState<DeckNode[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [types, setTypes] = useState<TypeSummary[]>([]);
  const [library, setLibrary] = useState<number | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [tagOpen, setTagOpen] = useState(false);
  const [confirm, setConfirm] = useState<null | "delete" | "reset" | "reschedule">(null);
  const [phoneNavDir, setPhoneNavDir] = useState<"push" | "pop" | null>(null);
  const [phoneEditing, setPhoneEditing] = useState(false);
  const [mode, setMode] = useState<"preview" | "edit">("preview");
  const [detail, setDetail] = useState<ItemDetail | null>(null);
  const copy = (english: string, nearest: string) => (locale === "en" ? english : nearest);
  const shownConfirm = useRetainedValue(confirm ? { kind: confirm, count: checked.size } : null);
  const desktopDrawerOpen = !phone && Boolean(selected);
  const drawerPresence = usePresence(desktopDrawerOpen, EXIT_MS.drawer);
  const shownDrawerId = useRetainedValue(desktopDrawerOpen ? selected : null, drawerPresence.mounted);
  const bulkOpen = (!phone || selecting) && checked.size > 0;
  const bulkPresence = usePresence(bulkOpen, EXIT_MS.bar);
  const shownBulkCount = useRetainedValue(bulkOpen ? checked.size : null, bulkPresence.mounted) ?? 0;
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // The card drawer's width: dragged by its left edge via rAF DOM updates, remembered per device size, double-click resets.
  const drawerRef = useRef<HTMLElement>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [pageWidth, setPageWidth] = useState(() => (typeof window !== "undefined" ? window.innerWidth : 0));
  const widthKey = `etude.browse.drawer.${tablet ? "tablet" : "desktop"}`;
  const readSavedW = (key: string) => {
    try { return Number(localStorage.getItem(key)) || null; } catch { return null; }
  };
  const [savedW, setSavedW] = useState<number | null>(() => readSavedW(widthKey));
  useEffect(() => setSavedW(readSavedW(widthKey)), [widthKey]);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const sync = () => setPageWidth(root.clientWidth);
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(root);
    return () => ro.disconnect();
  }, []);
  const minW = 372;
  const maxW = Math.max(minW, pageWidth - 400);
  const split = pageWidth >= 860;
  const clampDrawerW = (w: number) => Math.round(Math.min(maxW, Math.max(minW, w)));
  const drawerW = split ? clampDrawerW(savedW ?? (pageWidth < 1140 ? minW : 432)) : pageWidth;
  const setDrawerW = (w: number | null) => {
    const clamped = w == null ? null : clampDrawerW(w);
    setSavedW(clamped);
    try { clamped == null ? localStorage.removeItem(widthKey) : localStorage.setItem(widthKey, String(clamped)); } catch {}
  };
  const resizeCleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => resizeCleanup.current?.(), []);
  const startResize = (e: React.PointerEvent) => {
    if (e.button > 0) return;
    e.preventDefault();
    resizeCleanup.current?.();
    const drawer = drawerRef.current;
    const startW = drawer?.offsetWidth || drawerW;
    document.body.classList.add("browse-resizing");
    const applyDom = (w: number) => {
      if (drawer) drawer.style.width = `${w}px`;
    };
    resizeCleanup.current = startDragResize({
      pointerId: e.pointerId,
      startCoord: e.clientX,
      startSize: startW,
      direction: -1,
      cursor: "col-resize",
      clamp: clampDrawerW,
      onFrame: applyDom,
      onCommit: (w) => {
        resizeCleanup.current = null;
        document.body.classList.remove("browse-resizing");
        setDrawerW(w);
      },
      onCancel: () => {
        resizeCleanup.current = null;
        document.body.classList.remove("browse-resizing");
        if (drawer) drawer.style.width = `${drawerW}px`;
      },
      onCleanup: () => {
        resizeCleanup.current = null;
        document.body.classList.remove("browse-resizing");
      },
    });
  };

  const fullQuery = useMemo(() => {
    const on = CHIPS.filter(([k]) => chips.has(k));
    const stages = phone ? [] : on.filter(([k]) => STAGES.has(k)).map(([, , q]) => q);
    const narrow = on.filter(([k]) => phone || !STAGES.has(k)).map(([, , q]) => q);
    const extra = [stages.length > 1 ? `(${stages.join(" OR ")})` : stages[0], ...narrow, chips.has(FLAG) && `tag:${FLAG}`, deckF && `deck:${quote(deckF)}`, typeF && `type:${quote(typeF)}`, tagF && `tag:${quote(tagF)}`].filter(Boolean);
    if (!extra.length) return query;
    return [query.trim() ? `(${query.trim()})` : "", ...extra].filter(Boolean).join(" ");
  }, [query, chips, deckF, typeF, tagF, phone]);
  const filtered = chips.size > 0 || !!deckF || !!typeF || !!tagF;

  const [loadingMore, setLoadingMore] = useState(false);
  type SearchRequest = { target: number; mode: "reset" | "refresh" | "more" };
  const pending = useRef<SearchRequest | null>(null);
  const run = useCallback(async (q = fullQuery, targetCount?: number) => {
    const request: SearchRequest = targetCount === undefined || pending.current?.mode === "reset"
      ? { target: PAGE, mode: "reset" }
      : { target: Math.max(targetCount, pending.current?.target ?? 0), mode: pending.current?.mode ?? "refresh" };
    pending.current = request;
    setLoadingMore(request.mode !== "refresh");
    try {
      const collected: SearchRow[] = [];
      const seen = new Set<number>();
      let offset = 0;
      let totalCount = 0;
      while (offset < request.target) {
        const chunk = Math.min(REFRESH_BATCH, request.target - offset);
        const r = await api.search(q, { limit: chunk, offset, order, reverse });
        if (pending.current !== request) return;
        totalCount = r.total;
        for (const row of r.rows) {
          if (!seen.has(row.cardId)) {
            seen.add(row.cardId);
            collected.push(row);
          }
        }
        offset += r.rows.length;
        if (r.rows.length < chunk || offset >= r.total) break;
      }
      // Blank Browse excludes individually archived items. Don't hide the way back to them.
      const archived = !q.trim() && !totalCount && (await api.search("is:archived", { limit: 0 })).total > 0;
      if (pending.current !== request) return;
      setOnlyArchived(archived);
      setResultQuery(q);
      if (!q.trim()) setLibrary(totalCount);
      // Never apply a bulk action to invisible items left over from a different result set.
      const visible = new Set(collected.map((r) => r.itemId));
      setChecked((current) => current.size ? new Set([...current].filter((id) => visible.has(id))) : current);
      setCursor((current) => current && visible.has(current) ? current : null);
      setRows(collected);
      setTotal(totalCount);
      setError(null);
    } catch (e) {
      if (pending.current !== request) return;
      setError((e as Error).message);
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setLoadingMore(false);
      }
    }
  }, [fullQuery, order, reverse]);
  const loadMore = useCallback(async () => {
    if (loadingMore || rows.length >= total || (pending.current && pending.current.mode !== "refresh")) return;
    const target = rows.length + PAGE;
    setLoadingMore(true);
    // Let a refresh read the next page at its own offset, keeping the entire window in order.
    if (pending.current) {
      pending.current.target = target;
      pending.current.mode = "more";
      return;
    }
    const request: SearchRequest = { target, mode: "more" };
    pending.current = request;
    try {
      const r = await api.search(fullQuery, { limit: PAGE, offset: rows.length, order, reverse });
      if (pending.current !== request) return;
      setTotal(r.total);
      setRows((prev) => {
        const seen = new Set(prev.map((x) => x.cardId));
        const next = [...prev];
        for (const row of r.rows) {
          if (!seen.has(row.cardId)) {
            seen.add(row.cardId);
            next.push(row);
          }
        }
        return next;
      });
      setError(null);
    } catch (e) {
      if (pending.current !== request) return;
      setError((e as Error).message);
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setLoadingMore(false);
      }
    }
  }, [loadingMore, rows.length, total, fullQuery, order, reverse]);
  // A save or Undo can finish after the user has changed the search or sort.
  const refresh = useRef<() => void>(() => {});
  refresh.current = () => void run(fullQuery, Math.max(PAGE, rows.length));

  // Debounce typing, not opening Browse (including deep links) or switching sort/filter controls.
  const previousQuery = useRef(query);
  useEffect(() => {
    const typing = previousQuery.current !== query;
    previousQuery.current = query;
    pending.current = { target: PAGE, mode: "reset" };
    setLoadingMore(true);
    const t = setTimeout(() => {
      if (listRef.current) listRef.current.scrollTop = 0;
      void run(fullQuery);
    }, typing ? 180 : 0);
    return () => {
      clearTimeout(t);
      pending.current = null;
    };
  }, [query, fullQuery, order, reverse, run]);

  const { path: locPath, params: locParams } = useLocation();
  const replaceRoute = useReplaceRoute();
  const locUrlRef = useRef("");
  locUrlRef.current = locPath + (locParams.toString() ? `?${locParams}` : "");

  const route = useRef({ initialQuery, openItem });
  useEffect(() => {
    if (route.current.initialQuery !== initialQuery || route.current.openItem !== openItem) {
      route.current = { initialQuery, openItem };
      // A link or history navigation can reuse this screen. Our own URL writes already match.
      if (query !== initialQuery || selected !== openItem) {
        setQuery(initialQuery);
        setSelected(openItem);
        setCursor(openItem);
        setChips(new Set());
        setDeckF("");
        setTypeF("");
        setTagF("");
        setChecked(new Set());
        setSelecting(false);
      }
      return;
    }
    const p = new URLSearchParams();
    if (query) p.set("q", query);
    if (selected) p.set("item", selected);
    const url = `/browse${p.toString() ? `?${p}` : ""}`;
    if (locUrlRef.current !== url) replaceRoute(url);
  }, [initialQuery, openItem, query, selected, replaceRoute]);

  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let live = true;
    api.decks().then((d) => { if (live) setDecks(d); }).catch(() => {});
    api.tags().then((t) => { if (live) setTags(t.map((x) => x.tag)); }).catch(() => {});
    api.types().then((types) => { if (live) setTypes(types); }).catch(() => {});
    return () => { live = false; };
  }, [revision]);
  // The inspector's figures and flag. The editor loads its own copy, which drafts are merged into.
  useEffect(() => {
    if (phone || !shownDrawerId) return;
    let live = true;
    void (async () => {
      try {
        const item = await api.item(shownDrawerId);
        if (live) setDetail(item);
      } catch { /* The editor reports a card that can't be loaded. */ }
    })();
    return () => { live = false; };
  }, [phone, shownDrawerId, revision]);
  // An unfiltered page already carries the library total. Refresh a filtered count after edits,
  // even if the previous count was still in flight.
  const needsCount = !!fullQuery.trim() && library == null;
  useEffect(() => {
    if (!needsCount) return;
    let live = true;
    api.search("", { limit: 0 }).then(
      (r) => { if (live) setLibrary(r.total); },
      () => { if (live) setLibrary(null); },
    );
    return () => { live = false; };
  }, [needsCount, revision]);
  const changed = () => { setLibrary(null); setRevision((r) => r + 1); refresh.current(); };
  useScreenRefresh(changed);
  const importFile = useImportPicker(changed);

  const items = useMemo(() => groupItems(rows), [rows]);
  const words = useMemo(() => searchWords(query), [query]);
  const typeName = useMemo(() => new Map(types.map((item) => [item.id, builtinTypeName(item, t)])), [types, locale, t]);
  const deckNames = useMemo(() => decks.map((d) => d.name), [decks]);
  const deckIconMap = useMemo(() => new Map(decks.map((d) => [d.name, d.icon])), [decks]);

  // Every pane keeps the same row pitch when the inspector opens, including during drag.
  const rowHeight = phone ? PHONE_ROW : DESKTOP_ROW;
  const virtualize = items.length > VIRTUALIZE_THRESHOLD;
  const [virtScroll, setVirtScroll] = useState({ top: 0, height: 800 });
  useEffect(() => {
    const scroller = listRef.current;
    if (!virtualize || !scroller) return;
    let raf = 0;
    const sync = () => {
      raf = 0;
      const top = scroller.scrollTop;
      const height = scroller.clientHeight || 800;
      setVirtScroll((prev) =>
        Math.abs(prev.top - top) < rowHeight / 2 && prev.height === height ? prev : { top, height },
      );
    };
    const schedule = () => {
      if (raf === 0) raf = requestAnimationFrame(sync);
    };
    sync();
    scroller.addEventListener("scroll", schedule, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    ro?.observe(scroller);
    return () => {
      if (raf !== 0) cancelAnimationFrame(raf);
      scroller.removeEventListener("scroll", schedule);
      ro?.disconnect();
    };
  }, [virtualize, rowHeight]);

  // The row the arrow keys are on. The drawer opens with Enter or a click and then follows it.

  useScreenLines("browse", [`Browse${query ? ` searching "${query}"` : ""}${selected ? `, item ${selected} open in the editor` : ""}`]);

  const open = useCallback((id: string) => {
    if (id !== selected) requestExit(() => { setCursor(id); setSelected(id); setPhoneEditing(false); });
  }, [selected, requestExit]);
  const toggle = useCallback((id: string) => {
    setSelecting(true);
    setChecked((c) => {
      const n = new Set(c);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  }, []);
  const endSelect = () => { setSelecting(false); setChecked(new Set()); };
  const allChecked = items.length > 0 && checked.size === items.length && items.every((r) => checked.has(r.itemId));

  const step = (k: number) => {
    if (!items.length) return;
    let i = items.findIndex((r) => r.itemId === (selected ?? cursor));
    i = i < 0 ? 0 : Math.max(0, Math.min(items.length - 1, i + k));
    // Stepping towards the end of what's loaded brings in the next page.
    if (!phone && k > 0 && i >= items.length - 5) void loadMore();
    const id = items[i].itemId;
    if (id === selected) return;
    requestExit(() => selectRow(id, i));
  };
  const selectRow = (id: string, i: number) => {
    const focus = document.activeElement;
    if (focus instanceof HTMLElement && focus.closest(".browse-page") && !focus.closest("#browse-inspector")) focus.blur();
    setCursor(id);
    if (selected) setSelected(id);
    requestAnimationFrame(() => {
      const scroller = listRef.current;
      if (!scroller) return;
      const el = scroller.querySelector(`[data-id="${CSS.escape(id)}"]`);
      if (el) {
        el.scrollIntoView({ block: "nearest" });
      } else if (virtualize) {
        const headerH = scroller.querySelector("thead")?.offsetHeight ?? 0;
        const rowTop = i * rowHeight;
        const rowBottom = rowTop + rowHeight;
        if (rowTop < scroller.scrollTop) scroller.scrollTop = rowTop;
        else if (rowBottom > scroller.scrollTop + scroller.clientHeight - headerH) {
          scroller.scrollTop = Math.max(0, rowBottom - scroller.clientHeight + headerH);
        }
      }
    });
  };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (resizeCleanup.current) return;
      if (rootRef.current?.closest("[inert]")) return;
      if (rootRef.current?.closest(".notes-split.is-multi .note-pane:not(.is-focus)")) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest("[data-agent-panel], [data-minimi-chat], .excalidraw")) return;
      const typing = !!t?.closest("input, textarea, select, [contenteditable=true], .cm-editor");
      const overlay = !!document.querySelector(':is([role=dialog], [role=menu], [role=alertdialog], [role=listbox]):not([data-state=closed])');
      if (!overlay && (!typing || t === searchRef.current) && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (e.key === "Escape" && !overlay) {
        if (typing && t === searchRef.current) {
          e.preventDefault();
          searchRef.current?.blur();
          return;
        }
        if (phone ? selecting : checked.size) {
          e.preventDefault();
          endSelect();
          return;
        }
        if (selected) {
          e.preventDefault();
          requestExit(() => setSelected(null));
          return;
        }
        return;
      }
      if (typing || overlay || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "/") { e.preventDefault(); searchRef.current?.focus(); return; }

      if (e.key === "ArrowDown" || e.key === "j") { e.preventDefault(); step(1); return; }
      if (e.key === "ArrowUp" || e.key === "k") { e.preventDefault(); step(-1); return; }
      if (e.key === "Enter" && !selected && cursor && !(t && t.closest("button, a"))) { e.preventDefault(); setSelected(cursor); return; }
      const current = selected ?? cursor;
      if (e.key === "x" && current && items.some((r) => r.itemId === current)) { toggle(current); return; }
      if (e.key === "n") { e.preventDefault(); setCreating(true); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [items, selected, cursor, selecting, checked, phone]);

  // ---------------------------------------------------------------- bulk actions, with Undo where it can be undone
  const ids = [...checked];
  const pickedRows = useMemo(() => rows.filter((r) => checked.has(r.itemId)), [rows, checked]);
  const after = (msg: string, undo?: () => Promise<unknown>, affected = ids) => {
    if (affected === ids) endSelect();
    const refreshAffected = () => {
      editorRef.current?.refresh(affected);
      changed();
    };
    refreshAffected();
    toast.success(msg, undo ? { action: { label: t("editor.common.undo"), onClick: async () => { try { await undo(); refreshAffected(); toast(t("editor.common.undone")); } catch (e) { toast.error((e as Error).message); } } } } : undefined);
  };
  const fail = (e: unknown) => toast.error((e as Error).message);
  const bulkMove = async (deck: string) => {
    const was = new Map<string, string[]>();
    for (const r of items) if (checked.has(r.itemId)) was.set(r.deck, [...(was.get(r.deck) ?? []), r.itemId]);
    try {
      await api.bulkItems("move", ids, { deck });
      after(t("editor.browse.movedToast", { count: ids.length, n: fmtNumber(ids.length), deck: deck.split("::").pop() ?? deck }), async () => { for (const [d, list] of was) await api.bulkItems("move", list, { deck: d }); });
    } catch (e) { fail(e); }
  };
  const bulkTag = async (add: string[], remove: string[]) => {
    const had = (tag: string) => items.filter((r) => checked.has(r.itemId) && r.tags.includes(tag)).map((r) => r.itemId);
    const undoRemove = add.map((tag) => {
      const before = new Set(had(tag));
      return [tag, ids.filter((id) => !before.has(id))] as const;
    });
    const undoAdd = remove.map((tag) => [tag, had(tag)] as const);
    try {
      await api.bulkItems("tag", ids, { add, remove });
      after(t("editor.browse.taggedToast", { count: ids.length, n: fmtNumber(ids.length) }), async () => {
        for (const [tag, list] of undoRemove) if (list.length) await api.bulkItems("tag", list, { add: [], remove: [tag] });
        for (const [tag, list] of undoAdd) if (list.length) await api.bulkItems("tag", list, { add: [tag], remove: [] });
      });
    } catch (e) { fail(e); }
  };
  const bulkSuspend = async (on: boolean) => {
    const cards = pickedRows.filter((r) => r.suspended !== on).map((r) => r.cardId);
    try {
      await api.bulkCards(on ? "suspend" : "unsuspend", cards);
      after(t(on ? "editor.browse.suspendedToast" : "editor.browse.unsuspendedToast", { count: ids.length, n: fmtNumber(ids.length) }), () => api.bulkCards(on ? "unsuspend" : "suspend", cards));
    } catch (e) { fail(e); }
  };
  const bulkArchive = async (on: boolean) => {
    const list = items.filter((r) => checked.has(r.itemId) && r.archived !== on).map((r) => r.itemId);
    try {
      await api.bulkItems(on ? "archive" : "unarchive", list);
      after(t(on ? "editor.browse.archivedToast" : "editor.browse.unarchivedToast", { count: ids.length, n: fmtNumber(ids.length) }), () => api.bulkItems(on ? "unarchive" : "archive", list));
    } catch (e) { fail(e); }
  };
  const bulkReset = async () => {
    try {
      await api.bulkCards("reset", pickedRows.map((r) => r.cardId));
      after(t("editor.browse.resetToast", { count: ids.length, n: fmtNumber(ids.length) }));
    } catch (e) { fail(e); }
  };
  const bulkReschedule = async () => {
    try {
      let n = 0;
      for (let i = 0; i < ids.length; i += 100) n += (await api.reschedule({ query: ids.slice(i, i + 100).map((id) => `id:${quote(id)}`).join(" OR ") })).rescheduled;
      after(t("decks.options.rescheduledToast", { count: n, n: fmtNumber(n) }));
    } catch (e) { fail(e); }
  };
  const setFlag = async (id: string, on: boolean) => {
    try {
      await api.bulkItems("tag", [id], { add: on ? [FLAG] : [], remove: on ? [] : [FLAG] });
      editorRef.current?.refresh([id]);
      changed();
    } catch (e) { fail(e); }
  };
  const setSuspended = async (item: ItemDetail, on: boolean) => {
    const cards = item.cards.filter((c) => Boolean(c.suspended) !== on).map((c) => c.id);
    try {
      await api.bulkCards(on ? "suspend" : "unsuspend", cards);
      after(t(on ? "editor.item.suspendedToast" : "editor.item.unsuspendedToast"), () => api.bulkCards(on ? "unsuspend" : "suspend", cards), [item.id]);
    } catch (e) { fail(e); }
  };
  const bulkDelete = async () => {
    try {
      await api.bulkItems("delete", ids);
      if (selected && ids.includes(selected)) setSelected(null);
      endSelect();
      changed();
      toast.success(t("editor.browse.deletedToast", { count: ids.length, n: fmtNumber(ids.length) }));
    } catch (e) { fail(e); }
  };

  // Only the current unfiltered response can prove the collection is empty. A previous
  // zero is not evidence while a different search is debouncing or after a failed request.
  const loaded = resultQuery === fullQuery;
  const zero = loaded && !error && total === 0;
  const empty = zero && !fullQuery.trim() && !onlyArchived;
  const showTools = !empty && (resultQuery !== null || !!fullQuery || !!error);
  const clear = () => {
    setQuery(""); setChips(new Set()); setDeckF(""); setTypeF(""); setTagF("");
    if (!phone) searchRef.current?.focus();
  };
  const sortBy = (o: string) => {
    if (order === o) setReverse((v) => !v);
    else { setOrder(o); setReverse(false); }
  };
  const descending = DESCENDING.has(order) !== reverse;
  const Direction = descending ? ArrowDown : ArrowUp;
  const orders = [
    ...ORDERS.map(([value]) => ({ value, label: t(`editor.order.${value}`) })),
    ...COLS.filter(([, , value]) => !ORDERS.some(([v]) => v === value)).map(([, key, value]) => ({ value, label: t(key) })),
  ];
  const orderLabel = orders.find((o) => o.value === order)?.label;
  const sortMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Action variant="ghost" className="browse-tool browse-sort" aria-label={`${t("editor.browse.sortBy")} · ${orderLabel}`} data-active={order !== "relevance" || reverse || undefined}>
          {order === "relevance" && !reverse ? <ArrowUpDown size={16} /> : <Direction size={16} />}
          <span className="truncate">{orderLabel}</span>
        </Action>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="browse-menu">
        <DropdownMenuLabel className="text-xs text-muted-foreground">{t("editor.browse.sortBy")}</DropdownMenuLabel>
        {orders.map(({ value, label }) => (
          <DropdownMenuItem key={value} onSelect={() => sortBy(value)}>
            {label}{value === order && <Direction className="ml-auto" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const syntax = /(^|\s|\()-?[a-z]+:/i.test(query);
  const [searchFocused, setSearchFocused] = useState(false);
  const search = (
    <SearchField size="roomy" containerClassName="browse-search" ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)}
      onFocus={() => setSearchFocused(true)} onBlur={() => setSearchFocused(false)}
      placeholder={t(searchFocused ? "editor.browse.searchPlaceholder" : "editor.browse.searchAria")} title={t("editor.browse.searchPlaceholder")}
      aria-label={t("editor.browse.searchAria")} autoComplete="off" spellCheck={false} className={cn(syntax && "font-mono")}
      aria-keyshortcuts="Meta+K Control+K"
      clear={query ? { label: t("editor.common.clearSearch"), run: () => setQuery("") } : undefined} />
  );
  const toggleChip = (key: string) => setChips((current) => {
    const next = new Set(current);
    next.has(key) ? next.delete(key) : next.add(key);
    return next;
  });
  const mark = (key: string) => key === "new" || key === "learning" || key === "due"
    ? <HomeMark kind={key === "new" ? "new" : key === "learning" ? "learn" : "review"} /> : null;
  const filters = (
    <div className="browse-tools">
      {search}
      <div className="browse-pickers">
        {deckF ? (
          <Action variant="ghost" className="browse-tool" data-active="true" onClick={() => setDeckF("")} aria-label={t("editor.browse.clearDeckAria", { deck: deckF })}>
            <span className="truncate">{deckF.split("::").pop()}</span><X size={14} />
          </Action>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Action variant="ghost" className="browse-tool"><span className="truncate">{t("editor.browse.allDecks")}</span><ChevronDown size={13} /></Action>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="browse-menu">
              {decks.filter((d) => !d.archived).map((d) => (
                <DropdownMenuItem key={d.name} onSelect={() => setDeckF(d.name)} style={{ paddingLeft: 10 + Math.min(6, d.depth) * 14 }}>
                  <span className="truncate" title={d.name}>{d.name.split("::").pop()}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {typeF ? (
          <Action variant="ghost" className="browse-tool" data-active="true" onClick={() => setTypeF("")}>
            <span className="truncate">{typeName.get(typeF) ?? typeF}</span><X size={14} />
          </Action>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Action variant="ghost" className="browse-tool"><span className="truncate">{t("editor.browse.anyType")}</span><ChevronDown size={13} /></Action>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="browse-menu">
              {types.map((item) => <DropdownMenuItem key={item.id} onSelect={() => setTypeF(item.id)}>{builtinTypeName(item, t)}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Action variant="ghost" className="browse-tool browse-filter-menu" aria-label={t("notes.database.filter")} data-active={chips.size > 0 || undefined}>
            <SlidersHorizontal size={17} /><span>{t("notes.database.filter")}</span>
          </Action>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="browse-menu">
          {CHIPS.map(([key, label]) => (
            <DropdownMenuCheckboxItem key={key} checked={chips.has(key)} onCheckedChange={() => toggleChip(key)}>
              {mark(key)}{t(label)}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {sortMenu}
      <div className="browse-chips" data-filtered={filtered || undefined}>
        {CHIPS.filter(([key]) => chips.has(key)).map(([key, label, term]) => (
          <Action variant="ghost" key={key} className="browse-tool browse-chip" aria-pressed onClick={() => toggleChip(key)} title={term}>
            {mark(key)}{t(label)}<X size={12} />
          </Action>
        ))}
        {filtered && <Action variant="ghost" className="browse-tool browse-clear" onClick={clear} title={t("editor.browse.clearSearchAndFilters")} aria-label={t("editor.browse.clearSearchAndFilters")}><X size={14} />{t("decks.options.clear")}</Action>}
      </div>
    </div>
  );

  const railChip = ([key, label]: (typeof FILTERS)[number]) => (
    <button key={key} type="button" className="pdr-chip" aria-pressed={chips.has(key)} onClick={() => { haptic("selection"); toggleChip(key); }}>{t(label)}</button>
  );
  const railPick = (kind: "deck" | "tag" | "type", value: string, label: string) => (
    <button type="button" className="pdr-chip" aria-haspopup="dialog" aria-pressed={!!value} onClick={() => { haptic("light"); setPicker(kind); }}>
      <span className="truncate">{value ? label : t(kind === "tag" ? "editor.common.tag" : `editor.common.${kind}`)}</span><ChevronDown size={13} aria-hidden />
    </button>
  );
  const phoneFilters = (
    <div className="pdr-browse-tools">
      {search}
      <div className="pdr-rail" role="group" aria-label={t("notes.database.filter")}>
        {RAIL_LEAD.map(railChip)}
        {railPick("deck", deckF, deckF.split("::").pop() ?? "")}
        {tags.length > 0 && railPick("tag", tagF, `#${tagF}`)}
        {railPick("type", typeF, typeName.get(typeF) ?? typeF)}
        <button type="button" className="pdr-chip" aria-haspopup="dialog" aria-label={`${t("editor.browse.sortBy")} · ${orderLabel}`} aria-pressed={order !== "relevance" || reverse} onClick={() => { haptic("light"); setPicker("sort"); }}>
          <span className="truncate">{order === "relevance" && !reverse ? t("editor.browse.sortBy") : orderLabel}</span>
          {order === "relevance" && !reverse ? <ArrowUpDown size={13} aria-hidden /> : <Direction size={13} aria-hidden />}
        </button>
        {RAIL_TAIL.map(railChip)}
        {filtered && <button type="button" className="pdr-chip is-plain" onClick={() => { haptic("light"); clear(); }}>{t("editor.browse.clearFilters")}</button>}
      </div>
    </div>
  );
  const anyDeck = { value: "", label: t("editor.browse.allDecks") };
  const pickers = phone && (
    <>
      <PhonePickSheet open={picker === "deck"} onClose={() => setPicker(null)} title={t("editor.common.deck")} value={deckF} onPick={setDeckF} searchLabel={t("home.header.search")}
        options={[anyDeck, ...decks.filter((d) => !d.archived).map((d) => ({ value: d.name, label: d.name.split("::").pop() ?? d.name, depth: d.depth }))]} />
      <PhonePickSheet open={picker === "tag"} onClose={() => setPicker(null)} title={t("editor.common.tag")} value={tagF} onPick={setTagF} searchLabel={t("home.header.search")}
        options={[{ value: "", label: t("editor.browse.anyTag") }, ...tags.map((tag) => ({ value: tag, label: tag }))]} />
      <PhonePickSheet open={picker === "type"} onClose={() => setPicker(null)} title={t("editor.common.type")} value={typeF} onPick={setTypeF} searchLabel={t("editor.types.searchPlaceholder")}
        options={[{ value: "", label: t("editor.browse.anyType") }, ...types.map((item) => ({ value: item.id, label: builtinTypeName(item, t) }))]} />
      <PhonePickSheet open={picker === "sort"} onClose={() => setPicker(null)} title={t("editor.browse.sortBy")} value={order} onPick={sortBy}
        options={orders.map(({ value, label }) => ({ value, label: label ?? value }))} />
    </>
  );

  const header = phone ? (
    <>
      <PhoneTitle
        title={t("editor.browse.title")}
        className="lib-phone-title px-0 pb-2"
        actions={showTools ? (
          <>
            {(items.length > 0 || selecting) && (
              <button
                type="button"
                className="min-h-[44px] px-2 text-[14.5px] font-medium text-muted-foreground active:text-foreground"
                aria-label={selecting ? t("editor.common.done") : t("editor.common.select")}
                data-active={selecting || undefined}
                onClick={() => {
                  haptic("selection");
                  if (selecting) endSelect();
                  else setSelecting(true);
                }}
              >
                {selecting ? t("editor.common.done") : t("editor.common.select")}
              </button>
            )}
            <PhoneIconButton label={t("editor.browse.newCard")} onClick={() => setCreating(true)}>
              <Plus strokeWidth={1.9} />
            </PhoneIconButton>
          </>
        ) : undefined}
      />
      {loaded && !empty && !error && (
        <span data-browse-count aria-live="polite" className="sr-only">
          {library != null && total !== library ? t("editor.browse.countOfTotal", { count: fmtNumber(total), total: fmtNumber(library) }) : t("editor.common.cardCount", { count: total, n: fmtNumber(total) })}
        </span>
      )}
    </>
  ) : (
    <header className="browse-head-bar">
      <div className="browse-heading">
        <PageTitle>{t("editor.browse.title")}</PageTitle>
        {loaded && !empty && !error && (
          <span data-browse-count aria-live="polite">
            {library != null && total !== library ? t("editor.browse.countOfTotal", { count: fmtNumber(total), total: fmtNumber(library) }) : t("editor.common.cardCount", { count: total, n: fmtNumber(total) })}
          </span>
        )}
      </div>
      {showTools && (
        <div className="browse-actions">
          {(items.length > 0 || selecting) && (
            <Action variant="ghost" className="browse-tool" aria-label={selecting ? t("editor.common.done") : t("editor.common.select")} data-active={selecting || undefined} onClick={() => selecting ? endSelect() : setSelecting(true)}>
              <ListChecks size={17} /><span>{selecting ? t("editor.common.done") : t("editor.common.select")}</span>
            </Action>
          )}
          <Action className="browse-new-btn" aria-keyshortcuts="N" onClick={() => setCreating(true)} aria-label={t("editor.browse.newCard")} title={t("editor.browse.newCardTitle")}>
            <Plus size={18} /><span>{t("editor.browse.newCard")}</span>
          </Action>
        </div>
      )}
    </header>
  );

  const bulkBar = bulkPresence.mounted && (
    <div {...bulkPresence.props} className="browse-fi browse-bulk">
      <b>{t("editor.bulk.selectedCount", { n: fmtNumber(shownBulkCount) })}</b>
      <Action variant="ghost" onClick={() => setMoveOpen(true)} aria-label={t("editor.common.move")}><FolderInput size={16} /><span>{t("editor.common.move")}</span></Action>
      <Action variant="ghost" onClick={() => setTagOpen(true)} aria-label={t("editor.common.tags")}><Tag size={16} /><span>{t("editor.common.tags")}</span></Action>
      <Action variant="ghost" className="browse-bulk-wide" onClick={() => bulkSuspend(true)}><Pause size={16} />{t("editor.common.suspend")}</Action>
      <Action variant="ghost" className="browse-bulk-wide" onClick={() => setConfirm("reset")}><RotateCcw size={16} />{t("editor.common.startOver")}</Action>
      <Action variant="ghost" className="browse-bulk-wide" onClick={() => setConfirm("delete")}><Trash2 size={16} />{t("editor.common.delete")}</Action>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Action variant="ghost" icon aria-label={t("editor.common.moreActions")}><MoreHorizontal size={18} /></Action></DropdownMenuTrigger>
        <DropdownMenuContent className="browse-menu" align="end">
          <DropdownMenuItem onSelect={() => bulkSuspend(true)}><Pause />{t("editor.common.suspend")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => bulkSuspend(false)}><Play />{t("editor.common.unsuspend")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => bulkArchive(true)}><Archive />{t("editor.common.archive")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => bulkArchive(false)}><ArchiveRestore />{t("editor.common.unarchive")}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setConfirm("reset")}><RotateCcw />{t("editor.common.startOver")}</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirm("delete")}><Trash2 />{t("editor.common.delete")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Action variant="ghost" icon onClick={endSelect} title={t("editor.browse.doneTitle")} aria-label={t("editor.bulk.clearSelection")}><X size={17} /></Action>
    </div>
  );

  const noMatch = onlyArchived ? (
    <div className="browse-blank">
      <h2>{t("editor.browse.onlyArchived")}</h2>
      <div className="collection-empty-actions">
        <Action variant="outline" onClick={() => setQuery("is:archived")}>{t("editor.browse.showArchived")}</Action>
      </div>
    </div>
  ) : (
    <div className="browse-blank">
      <SearchX size={32} strokeWidth={1.4} aria-hidden />
      <h2>{t("editor.browse.noMatchTitle")}</h2>
      <span>{query.trim() ? (filtered ? t("editor.browse.noMatchQueryAndFilters", { query }) : t("editor.browse.noMatchQuery", { query })) : t("editor.browse.noMatchFilters")}</span>
      <div className="collection-empty-actions">
        <Action variant="outline" onClick={clear}>{t(filtered ? (query.trim() ? "editor.browse.clearSearchAndFilters" : "editor.browse.clearFilters") : "editor.common.clearSearch")}</Action>
      </div>
    </div>
  );
  const more = total > rows.length && (
    <div className="flex justify-center py-4">
      <Action variant="outline" disabled={loadingMore} onClick={() => void loadMore()}>{t("editor.browse.showMore", { n: fmtNumber(Math.min(PAGE, total - rows.length)) })}</Action>
    </div>
  );
  const dialogs = (
    <>
      <MoveDialog open={moveOpen} onOpenChange={setMoveOpen} decks={deckNames} onMove={bulkMove} />
      <TagDialog open={tagOpen} onOpenChange={setTagOpen} tags={tags} onApply={bulkTag} />
      <AlertDialog open={Boolean(confirm)} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {shownConfirm?.kind === "reschedule" ? t("decks.options.rescheduleTitle") : shownConfirm?.kind === "delete"
                ? t("editor.browse.deleteCardsTitle", { count: shownConfirm.count, n: fmtNumber(shownConfirm.count) })
                : t("editor.browse.resetCardsTitle", { count: shownConfirm?.count ?? 0, n: fmtNumber(shownConfirm?.count ?? 0) })}
            </AlertDialogTitle>
            <AlertDialogDescription>{shownConfirm?.kind === "reschedule" ? t("decks.options.rescheduleBody") : shownConfirm?.kind === "delete" ? t("editor.bulk.deleteDesc") : t("editor.browse.resetCardsDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("editor.common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant={shownConfirm?.kind === "delete" ? "destructive" : "default"} onClick={() => confirm && (confirm === "delete" ? bulkDelete() : confirm === "reschedule" ? bulkReschedule() : bulkReset())}>
              {shownConfirm?.kind === "delete" ? t("editor.common.delete") : shownConfirm?.kind === "reschedule" ? t("decks.options.reschedule") : t("editor.common.startOver")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  // Fills the pane on desktop (under the tab bar) and the window on phones (cancelling main's bottom padding).
  const H = phone ? "h-[calc(100dvh-var(--tabbar-h))] -mb-6" : "h-full";
  const renderEditor = (id: string, interactive: boolean) => (
    <ItemEditor
      key={id}
      ref={interactive ? editorRef : undefined}
      id={id}
      gutter={!phone}
      closeX={!phone}
      onBack={() => interactive && requestExit(() => {
        if (phone && phoneEditing) {
          setPhoneEditing(false);
        } else {
          setPhoneNavDir("pop");
          setSelected(null);
        }
      })}
      decks={deckNames}
      deckNodes={decks}
      tags={tags}
      onDirtyChange={(d) => interactive && setDirtyId(d ? id : null)}
      onSaved={(stillDirty) => {
        if (!interactive) return;
        changed();
        if (phone && phoneEditing && !stillDirty) setPhoneEditing(false);
      }}
      onDeleted={() => {
        if (!interactive) return;
        setPhoneNavDir("pop");
        setPhoneEditing(false);
        setSelected(null);
        changed();
      }}
      onDuplicate={(newId) => {
        if (!interactive) return;
        setSelected(newId);
        setCursor(newId);
        changed();
      }}
    />
  );

  const visibleCols = COLS.filter(([key, , sort]) => {
    if (key === "deck" || key === "type") return false;
    return key !== "every" && key !== "missed" || order === sort;
  });
  const iconOf = (deck: string) => deckIconMap.get(deck.split("::")[0]) ?? null;
  const virtStart = virtualize ? Math.max(0, Math.floor(virtScroll.top / rowHeight) - VIRTUAL_OVERSCAN) : 0;
  const virtEnd = virtualize ? Math.min(items.length, Math.ceil((virtScroll.top + virtScroll.height) / rowHeight) + VIRTUAL_OVERSCAN) : items.length;
  const visibleItems = virtualize ? items.slice(virtStart, virtEnd) : items;
  const topSpacerH = virtStart * rowHeight;
  const bottomSpacerH = Math.max(0, (items.length - virtEnd) * rowHeight);

  // Manage → Browse supplies an exact deck search rather than the filter chip.
  const scope = /^deck:(?:"([^"]+)"|([^\s()"]+))$/i.exec(query.trim());
  const defaultDeck = deckF || (scope && deckNames.find((name) => name === (scope[1] ?? scope[2]))) || undefined;
  const deckMap = useMemo(() => new Map(decks.map((d) => [d.name, d])), [decks]);
  const fullInspector = phone ? !!selected : !split && drawerPresence.mounted;
  const flagLabels = useMemo(() => [locale === "en" ? "Flag" : FLAG, locale === "en" ? "Remove flag" : `${t("editor.common.remove")} · ${FLAG}`] as const, [locale, t]);
  const flagRow = useRef(setFlag);
  flagRow.current = setFlag;
  const onFlag = useCallback((id: string, on: boolean) => void flagRow.current(id, on), []);
  if (!phone) {
    const chip = (key: string, label: string, term: string) => (
      <button key={key} type="button" className="bu-chip" aria-pressed={chips.has(key)} title={term} onClick={() => toggleChip(key)}>{label}</button>
    );
    const cols = COLS.filter(([key, , sort]) => key !== "deck" && (key !== "missed" && key !== "edited" || order === sort));
    const colLabel = (key: string, label: string) => key === "next" ? copy("Next due", t(label)) : key === "every" ? copy("Interval", t(label)) : t(label);
    const picked = items.filter((r) => checked.has(r.itemId));
    const allFlagged = picked.length > 0 && picked.every((r) => r.tags.includes(FLAG)), allSuspended = pickedRows.length > 0 && pickedRows.every((r) => r.suspended);
    const row = items.find((r) => r.itemId === shownDrawerId), shown = detail?.id === shownDrawerId ? detail : null;
    const at = items.findIndex((r) => r.itemId === shownDrawerId);
    const deck = shown?.deck ?? row?.deck, itemTags = shown?.tags ?? row?.tags ?? [];
    const flagged = itemTags.includes(FLAG), suspended = shown ? shown.cards.length > 0 && shown.cards.every((c) => c.suspended) : false;
    return (
      <div ref={rootRef} className="browse-root browse-page bu-page" data-selecting style={{ "--row-h": `${rowHeight}px` } as React.CSSProperties}>
        <header className="bu-head" inert={fullInspector}>
          <div className="bu-head-row">
            <PageTitle>{t("editor.browse.title")}</PageTitle>
            {showTools && (
              <div className="bu-actions">
                {search}
                <button type="button" className="bu-btn is-primary" aria-keyshortcuts="N" onClick={() => setCreating(true)} title={t("editor.browse.newCardTitle")}><Plus size={15} aria-hidden />{t("editor.browse.newCard")}</button>
              </div>
            )}
          </div>
          <div className="bu-head-row">
            <FlashcardsDesktopNav current="browse" />
            {showTools && (
              <div className="bu-controls">
                <div className="bu-chips" role="group" aria-label={t("notes.database.filter")}>
                  {deckF && <button type="button" className="bu-chip is-on" onClick={() => setDeckF("")} aria-label={t("editor.browse.clearDeckAria", { deck: deckF })}><span className="truncate">{deckF.split("::").pop()}</span><X size={12} aria-hidden /></button>}
                  {typeF && <button type="button" className="bu-chip is-on" onClick={() => setTypeF("")} aria-label={`${typeName.get(typeF) ?? typeF} · ${t("editor.common.remove")}`}><span className="truncate">{typeName.get(typeF) ?? typeF}</span><X size={12} aria-hidden /></button>}
                  {chips.has("today") && <button type="button" className="bu-chip is-on" onClick={() => toggleChip("today")}>{t("editor.filter.missedToday")}<X size={12} aria-hidden /></button>}
                  {CHIPS.filter(([key]) => key !== "today" && key !== "suspended").map(([key, label, term]) => chip(key, t(label), term))}
                  {chip(FLAG, copy("Flagged", FLAG), `tag:${FLAG}`)}
                  {chip("suspended", t("editor.filter.suspended"), "is:suspended")}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button type="button" className="bu-chip is-icon" aria-label={`${t("notes.database.filter")} · ${t("editor.browse.sortBy")}`} title={`${t("notes.database.filter")} · ${t("editor.browse.sortBy")}`}><SlidersHorizontal size={14} aria-hidden /></button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="browse-menu">
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>{t("editor.browse.col.deck")}</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="browse-menu">
                          <DropdownMenuItem onSelect={() => setDeckF("")}>{t("editor.browse.allDecks")}{!deckF && <Check className="ml-auto" />}</DropdownMenuItem>
                          {decks.filter((d) => !d.archived).map((d) => (
                            <DropdownMenuItem key={d.name} onSelect={() => setDeckF(d.name)} style={{ paddingLeft: 10 + Math.min(6, d.depth) * 14 }}>
                              <span className="truncate" title={d.name}>{d.name.split("::").pop()}</span>{deckF === d.name && <Check className="ml-auto" />}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>{t("editor.browse.col.type")}</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="browse-menu">
                          <DropdownMenuItem onSelect={() => setTypeF("")}>{t("editor.browse.anyType")}{!typeF && <Check className="ml-auto" />}</DropdownMenuItem>
                          {types.map((item) => <DropdownMenuItem key={item.id} onSelect={() => setTypeF(item.id)}>{builtinTypeName(item, t)}{typeF === item.id && <Check className="ml-auto" />}</DropdownMenuItem>)}
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>{t("editor.browse.sortBy")}</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="browse-menu">
                          {orders.map(({ value, label }) => <DropdownMenuItem key={value} onSelect={() => sortBy(value)}>{label}{value === order && <Direction className="ml-auto" />}</DropdownMenuItem>)}
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                      <DropdownMenuSeparator />
                      <DropdownMenuCheckboxItem checked={chips.has("today")} onCheckedChange={() => toggleChip("today")}>{t("editor.filter.missedToday")}</DropdownMenuCheckboxItem>
                      {filtered && <DropdownMenuItem onSelect={clear}>{t("editor.browse.clearSearchAndFilters")}</DropdownMenuItem>}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <small className="bu-count" data-browse-count aria-live="polite">{loaded && !error && t("editor.common.cardCount", { count: total, n: fmtNumber(total) })}</small>
              </div>
            )}
          </div>
        </header>
        <div className="bu-split" data-split={split && drawerPresence.mounted || undefined}>
          <section className="bu-list" inert={fullInspector}>
            <div className="deck-entry-browse-receipt">
              <NewItemDialog open={creating} onOpenChange={setCreating} decks={deckNames} types={types} defaultDeck={defaultDeck} onCreated={changed} />
            </div>
            {error && <p role="alert" className="bu-error">{error}</p>}
            <div ref={listRef} className="browse-tw">
              {empty ? (
                <div className="browse-blank">
                  <Blank />
                  <h2>{t("editor.browse.emptyTitle")}</h2>
                  <span>{t("editor.browse.emptyDesc")}</span>
                  <div className="bu-actions">
                    <button type="button" className="bu-btn is-primary" onClick={() => setCreating(true)}><Plus size={15} aria-hidden />{t("editor.browse.newCard")}</button>
                    <button type="button" className="bu-btn" onClick={importFile}><Upload size={15} aria-hidden />{t("editor.common.import")}</button>
                  </div>
                </div>
              ) : zero ? noMatch : !items.length ? !error && <RowBones /> : (
                <table>
                  <thead>
                    <tr>
                      <th className="browse-box-col">
                        <button type="button" className="browse-check" role="checkbox" aria-checked={allChecked ? true : checked.size ? "mixed" : false} aria-label={t("editor.browse.selectAll")}
                          onClick={() => setChecked(allChecked ? new Set() : new Set(items.map((r) => r.itemId)))}>
                          <span>{allChecked ? <Check size={11} strokeWidth={3} /> : checked.size > 0 && <Minus size={11} strokeWidth={3} />}</span>
                        </button>
                      </th>
                      {cols.map(([key, label, sort]) => (
                        <th key={key} className={key === "card" ? undefined : `bu-${key === "next" ? "due" : key === "missed" || key === "edited" ? "extra" : key}-col`} aria-sort={order === sort ? (descending ? "descending" : "ascending") : undefined}>
                          <button type="button" onClick={() => sortBy(sort)} title={t(`editor.browse.sortBy.${key}`)}>{colLabel(key, label)}{order === sort && <Direction size={11} aria-hidden />}</button>
                        </th>
                      )).sort((a, b) => Number(a.key === "recall") - Number(b.key === "recall"))}
                      <th className="bu-flag-col" aria-label={flagLabels[0]} />
                    </tr>
                  </thead>
                  <tbody data-rows-fade>
                    {topSpacerH > 0 && <tr aria-hidden><td style={{ height: topSpacerH }} /></tr>}
                    {visibleItems.map((r) => (
                      <DeskRow key={r.itemId} r={r} typeName={typeName.get(r.type) ?? r.type} decks={deckMap} words={words} active={(selected ?? cursor) === r.itemId}
                        checked={checked.has(r.itemId)} dirty={dirtyId === r.itemId && selected === r.itemId} order={order} flagLabels={flagLabels} onOpen={open} onToggle={toggle} onFlag={onFlag} />
                    ))}
                    {bottomSpacerH > 0 && <tr aria-hidden><td style={{ height: bottomSpacerH }} /></tr>}
                  </tbody>
                </table>
              )}
              {more}
            </div>
          </section>
          {drawerPresence.mounted && shownDrawerId && (
            <aside ref={drawerRef} {...drawerPresence.props} className={cn("browse-drawer", !split && "browse-full")} style={{ width: split ? drawerW : "100%" }} aria-label={t("editor.browse.cardPanelAria")}>
              {split && desktopDrawerOpen && (
                <div role="separator" aria-orientation="vertical" aria-label={t("editor.browse.resizeAria")}
                  aria-valuemin={minW} aria-valuemax={maxW} aria-valuenow={drawerW} tabIndex={0}
                  title={t("editor.browse.resizeTitle")} onPointerDown={startResize} onDoubleClick={() => setDrawerW(null)}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                      e.preventDefault();
                      setDrawerW(drawerW + (e.key === "ArrowLeft" ? 40 : -40));
                    }
                  }} className="browse-resize" />
              )}
              {/* The editor's own blocks and these are laid out as one column; browse-ui.css sets the order. */}
              <div id="browse-inspector" key={shownDrawerId} data-ready={deck != null || undefined} data-mode={mode}>
                {deck != null && (
                  <>
                    <div className="bu-crumb">
                      <Cover deck={deck} decks={deckMap} size={24} /><DeckPath deck={deck} />
                      <button type="button" className="bu-orb" onClick={() => requestExit(() => setSelected(null))} aria-label={t("editor.common.close")} title={t("editor.item.closeTitle")}><X size={15} aria-hidden /></button>
                    </div>
                    <div className="bu-bar">
                      <div className="bu-seg" role="group" aria-label={t("editor.browse.cardPanelAria")}>
                        <button type="button" aria-pressed={mode === "preview"} onClick={() => setMode("preview")}>{t("editor.typeEditor.preview")}</button>
                        <button type="button" aria-pressed={mode === "edit"} onClick={() => setMode("edit")}>{t("editor.common.edit")}</button>
                      </div>
                      {at >= 0 && (
                        <div className="bu-pager">
                          <button type="button" className="bu-orb" disabled={at === 0} onClick={() => step(-1)} aria-label={t("study.action.previousCard")}><ChevronLeft size={16} aria-hidden /></button>
                          <span>{fmtNumber(at + 1)} / {fmtNumber(rows.length < total ? total : items.length)}</span>
                          <button type="button" className="bu-orb" disabled={at === items.length - 1} onClick={() => step(1)} aria-label={t("study.watch.nextCard")}><ChevronRight size={16} aria-hidden /></button>
                        </div>
                      )}
                    </div>
                    {shown ? <Telemetry item={shown} /> : <div className="bu-memory is-loading" aria-hidden><span className="et-shimmer" /><span className="et-shimmer" /></div>}
                    <div className="bu-kind">
                      <span>{typeName.get(shown?.type ?? row?.type ?? "") ?? shown?.type ?? row?.type}</span>
                      {itemTags.filter((tag) => tag !== FLAG).map((tag) => <button key={tag} type="button" className="bu-tag" onClick={() => requestExit(() => setQuery(`tag:${quote(tag)}`))}>#{tag}</button>)}
                    </div>
                    <div className="bu-foot">
                      <button type="button" className="bu-btn" aria-pressed={flagged} data-flagged={flagged || undefined} onClick={() => void setFlag(shownDrawerId, !flagged)}><Flag size={14} aria-hidden />{copy(flagged ? "Flagged" : "Flag", FLAG)}</button>
                      <button type="button" className="bu-btn" disabled={!shown} onClick={() => shown && void setSuspended(shown, !suspended)}>{suspended ? <Play size={12} aria-hidden /> : <CirclePause size={15} aria-hidden />}{t(suspended ? "editor.common.unsuspend" : "editor.common.suspend")}</button>
                    </div>
                  </>
                )}
                {renderEditor(shownDrawerId, !drawerPresence.closing)}
              </div>
            </aside>
          )}
        </div>
        {bulkPresence.mounted && (
          <div {...bulkPresence.props} className="browse-fi bu-bulk" role="toolbar" aria-label={t("editor.common.moreActions")}>
            <b>{t("editor.bulk.selectedCount", { n: fmtNumber(shownBulkCount) })}</b>
            <button type="button" onClick={() => setMoveOpen(true)}>{t("editor.common.move")}</button>
            <button type="button" onClick={() => setTagOpen(true)}>{t("editor.common.tags")}</button>
            <button type="button" onClick={() => void (allFlagged ? bulkTag([], [FLAG]) : bulkTag([FLAG], []))}>{flagLabels[allFlagged ? 1 : 0]}</button>
            <button type="button" onClick={() => void bulkSuspend(!allSuspended)}>{t(allSuspended ? "editor.common.unsuspend" : "editor.common.suspend")}</button>
            <button type="button" onClick={() => setConfirm("reschedule")}>{t("decks.options.reschedule")}</button>
            <button type="button" className="is-danger" onClick={() => setConfirm("delete")}>{t("editor.common.delete")}</button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><button type="button" className="is-icon" aria-label={t("editor.common.moreActions")}><MoreHorizontal size={17} aria-hidden /></button></DropdownMenuTrigger>
              <DropdownMenuContent className="browse-menu" align="end">
                <DropdownMenuItem onSelect={() => bulkSuspend(true)}><Pause />{t("editor.common.suspend")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => bulkSuspend(false)}><Play />{t("editor.common.unsuspend")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setConfirm("reschedule")}><CalendarSync />{t("decks.options.reschedule")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => bulkArchive(true)}><Archive />{t("editor.common.archive")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => bulkArchive(false)}><ArchiveRestore />{t("editor.common.unarchive")}</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setConfirm("reset")}><RotateCcw />{t("editor.common.startOver")}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <button type="button" className="is-icon" onClick={endSelect} title={t("editor.browse.doneTitle")} aria-label={t("editor.bulk.clearSelection")}><X size={16} aria-hidden /></button>
          </div>
        )}
        {dialogs}
      </div>
    );
  }
  return (
    <div ref={rootRef} className={cn(H, "browse-root relative flex min-w-0 overflow-hidden")}>
      <section className={cn("ui-page browse-page", phone && phoneNavDir === "pop" && "m-nav-pop")} inert={fullInspector} data-selecting={selecting || undefined} style={{ "--row-h": `${rowHeight}px` } as React.CSSProperties}>
        {!phone && <FlashcardsSubpageNav current="browse" />}
        {header}
        {phone && <PhoneDecksTabs active="browse" />}
        <div className="deck-entry-browse-receipt">
          <NewItemDialog open={creating} onOpenChange={setCreating} decks={deckNames} types={types} defaultDeck={defaultDeck} onCreated={changed} />
        </div>
        {(showTools || (phone && resultQuery === null)) && (phone ? phoneFilters : filters)}
        {error && !(phone && !items.length) && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div ref={listRef} className="browse-tw">
          {phone && error && !items.length ? (
            <PhoneLoadError title={t("editor.browse.loadErrorTitle")} message={error} onRetry={() => { setError(null); void run(fullQuery); }}>
              {(filtered || query) && <button type="button" className="pdr-btn" onClick={clear}>{t("editor.browse.clearFilters")}</button>}
            </PhoneLoadError>
          ) : phone && resultQuery === null ? (
            <PhoneListSkeleton rows={7} label={t("decks.common.loading")} />
          ) : empty ? (
            <div className="browse-blank">
              <Blank />
              <h2>{t("editor.browse.emptyTitle")}</h2>
              <span>{t("editor.browse.emptyDesc")}</span>
              <div className="collection-empty-actions">
                <Action onClick={() => setCreating(true)}><Plus aria-hidden />{t("editor.browse.newCard")}</Action>
                <Action variant="outline" onClick={importFile}><Upload aria-hidden />{t("editor.common.import")}</Action>
              </div>
            </div>
          ) : zero ? noMatch : !items.length ? null : (
            <table className="w-full table-fixed border-separate border-spacing-0">
              <thead>
                <tr>
                  <th className="browse-box-col">
                    {selecting && <Box on={allChecked} label={t("editor.browse.selectAll")} onClick={() => setChecked(allChecked ? new Set() : new Set(items.map((r) => r.itemId)))} />}
                  </th>
                  {visibleCols.map(([k, label, sort, num]) => (
                    <th key={k} className={cn(`browse-${k === "every" || k === "missed" ? "extra" : k}-col`, num && "text-right")} aria-sort={order === sort ? (descending ? "descending" : "ascending") : undefined}>
                      <button type="button" onClick={() => sortBy(sort)} title={t(`editor.browse.sortBy.${k}`)}>
                        <span className="truncate">{t(label)}</span>{order === sort && <Direction size={13} />}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody data-rows-fade>
                {/* Spacers only set height. A colSpan would recreate columns hidden by container queries. */}
                {topSpacerH > 0 && <tr aria-hidden><td style={{ height: topSpacerH }} /></tr>}
                {visibleItems.map((r) => (
                  <TableRow key={r.itemId} r={r} typeName={typeName.get(r.type) ?? r.type} icon={iconOf(r.deck)}
                    words={words} active={(selected ?? cursor) === r.itemId} checked={checked.has(r.itemId)} selecting={selecting}
                    dirty={dirtyId === r.itemId && selected === r.itemId} order={order} phone={phone} onOpen={open} onToggle={toggle} />
                ))}
                {bottomSpacerH > 0 && <tr aria-hidden><td style={{ height: bottomSpacerH }} /></tr>}
              </tbody>
            </table>
          )}
          {more}
        </div>
        {bulkBar}
      </section>
      {phone && selected && (
        phoneEditing ? (
          <section className="browse-full m-nav-push" id="browse-inspector">{renderEditor(selected, true)}</section>
        ) : (
          <PhoneCardInspector
            id={selected}
            backLabel={t("editor.browse.title")}
            items={items}
            decks={decks}
            revision={revision}
            onClose={() => {
              setPhoneNavDir("pop");
              setPhoneEditing(false);
              setSelected(null);
            }}
            onEdit={() => setPhoneEditing(true)}
            onStep={(nextId) => {
              setCursor(nextId);
              setSelected(nextId);
            }}
            onChanged={changed}
          />
        )
      )}
      {pickers}
      {dialogs}
    </div>
  );
}
