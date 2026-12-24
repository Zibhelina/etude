import { Fragment, memo } from "react";
import { Check, ChevronRight, Flag, Pause } from "lucide-react";
import type { ItemRowData } from "@/components/item-editor";
import { daysWords } from "@/components/item-memory";
import { relative, type DeckNode, type SearchRow } from "@/lib/api";
import { DeckIcon } from "@/components/deck-icon";
import { editorialSkinUrl, resolveSingleDeckCover } from "@/lib/deck-skins";
import { hasPicture } from "@/lib/deck-icons";
import { useEtudeSrc } from "@/lib/local-url";
import { useLongPress } from "@/lib/phone";
import { HomeMark } from "@/components/home-primitives";
import { phoneStatusLabel } from "@/components/phone-cards";
import { cn } from "@/lib/utils";
import { fmtDateTime, fmtFixedPercent, fmtNumber, useI18n } from "@/lib/i18n";
import { DAY, FLAG } from "./query";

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

export function Box({ on, onClick, label }: { on: boolean; onClick(e: React.MouseEvent): void; label: string }) {
  return (
    <button className="browse-check" role="checkbox" aria-checked={on} aria-label={label} onClick={onClick}>
      <span>{on && <Check size={11} strokeWidth={2.5} />}</span>
    </button>
  );
}

export const TableRow = memo(function TableRow({ r, typeName, icon, words, active, checked, selecting, dirty, order, phone, onOpen, onToggle }: {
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

export function Blank() {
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
export function Cover({ deck, decks, size }: { deck: string; decks: DeckMap; size: number }) {
  const own = decks.get(deck), top = decks.get(deck.split("::")[0]);
  const icon = [own?.icon, top?.icon].find(hasPicture);
  const src = useEtudeSrc(
    resolveSingleDeckCover(
      { name: deck, skin: own?.config?.skin ?? top?.config?.skin, skinBundle: own?.config?.skinBundle ?? top?.config?.skinBundle },
      "square",
      false,
    ) ?? (icon ? null : editorialSkinUrl(deck.split("::")[0], "square")),
  );
  return (
    <span className="bu-cover" style={{ width: size, height: size }} aria-hidden>
      {src ? <img src={src} alt="" draggable={false} /> : icon ? <DeckIcon icon={icon} size={size} /> : null}
    </span>
  );
}

export function DeckPath({ deck }: { deck: string }) {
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

export const DeskRow = memo(function DeskRow({ r, typeName, decks, words, active, checked, dirty, order, flagLabels, onOpen, onToggle, onFlag }: {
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

export function RowBones() {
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
