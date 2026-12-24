import { currentLocale, intlLocale } from "@/lib/i18n";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import {
  ArrowUpRight,
  BadgeCheck,
  Bell,
  Check,
  File,
  MousePointerClick,
  Pencil,
  Plus,
  ShieldAlert,
  ShieldOff,
  UserPlus,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import { useEtudeSrc } from "@/lib/local-url";
import { navigate, withBase } from "@/lib/router";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { ToolPopover } from "@/components/ui/workspace";
import { DATABASE_CHANGED } from "../database-events";
import {
  DATE_REMINDS,
  databaseId,
  editProperty,
  isComputed,
  isDatabaseDate,
  rowTitle,
  type DatabaseDate,
  type DatabaseDateRemind,
  type DatabaseOption,
  type DatabaseVerification,
} from "../../../../src/core/database.ts";
import { isFormulaRichText, type FormulaRichText } from "../../../../src/core/database-formula.ts";
import { formatDateValue, formatValue, type ResolvedVerification } from "../../../../src/core/database-query.ts";
import {
  setRowParent,
  subitemDescendants,
  verificationStatus,
  wouldCreateSubitemCycle,
} from "../../../../src/core/database-structure.ts";
import {
  colors,
  dayKey,
  dt,
  findOption,
  isAmbiguousScalar,
  isImage,
  MenuSelect,
  message,
  personLabel,
  shift,
  strings,
  tone,
  toVerifyEndIso,
  useDb,
  verifyEndToDateInput,
  type CellValue,
  type DatabaseDoc,
  type DatabaseProperty,
  type DatabaseRow,
} from "./shared";

const COMMON_TIMEZONES = [
  "UTC",
  "America/Los_Angeles",
  "America/Denver",
  "America/Chicago",
  "America/New_York",
  "America/Sao_Paulo",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Australia/Sydney",
] as const;

const VERIFY_PRESETS: readonly { value: string; days: number | null; key: string }[] = [
  { value: "7", days: 7, key: "verify7d" },
  { value: "30", days: 30, key: "verify30d" },
  { value: "90", days: 90, key: "verify90d" },
  { value: "180", days: 180, key: "verify6m" },
  { value: "365", days: 365, key: "verify1y" },
  { value: "none", days: null, key: "verifyIndefinitely" },
  { value: "custom", days: null, key: "verifyCustomDate" },
];

const VERIFY_PRESET_VALUES = new Set(VERIFY_PRESETS.map((item) => item.value));

const REMIND_KEYS: Record<DatabaseDateRemind, string> = {
  none: "remindNone",
  at_time: "remindAtTime",
  "5m": "remind5m",
  "15m": "remind15m",
  "30m": "remind30m",
  "1h": "remind1h",
  "1d": "remind1d",
  "2d": "remind2d",
  "1w": "remind1w",
};

let zone = { name: "UTC", until: 0 };
/** Asking Intl is slow enough to notice across a table, so the answer is kept for a minute in case the device moves. */
function localTimeZone(): string {
  const now = Date.now();
  if (now < zone.until && zone.until - now <= 60_000) return zone.name;
  let name = "UTC";
  try {
    name = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    // Keep the fallback.
  }
  zone = { name, until: now + 60_000 };
  return name;
}

function activeLocale(): string {
  return intlLocale(currentLocale());
}

export function isSafeFormulaHref(href: unknown): href is string {
  if (typeof href !== "string" || /[\u0000-\u001f\u007f]/.test(href)) return false;
  const trimmed = href.trim();
  if (!trimmed || /^\/[\\/]/.test(trimmed) || trimmed.startsWith("\\")) return false;
  return /^(?:https?:\/\/|mailto:|\/(?![\\/]))/i.test(trimmed);
}

export function FormulaRichView({ value }: { value: FormulaRichText }) {
  return (
    <span className="db-fr">
      {value.segments.map((seg, i) => {
        const cls = [
          seg.bold && "db-fr-b",
          seg.italic && "db-fr-i",
          seg.underline && "db-fr-u",
          seg.strikethrough && "db-fr-s",
          seg.code && "db-fr-c",
        ]
          .filter(Boolean)
          .join(" ");
        const style: CSSProperties = {};
        if (seg.color) (style as Record<string, string>)["--fr-fg"] = tone(seg.color);
        if (seg.background) (style as Record<string, string>)["--fr-bg"] = tone(seg.background);
        const safeHref = isSafeFormulaHref(seg.href) ? seg.href.trim() : null;
        if (safeHref) {
          const isMailto = /^mailto:/i.test(safeHref);
          return (
            <a
              key={i}
              href={safeHref}
              className={cls || undefined}
              data-fg={seg.color ? "true" : undefined}
              data-bg={seg.background ? "true" : undefined}
              style={style}
              target={isMailto ? undefined : "_blank"}
              rel={isMailto ? undefined : "noopener noreferrer"}
              onClick={(e) => e.stopPropagation()}
            >
              {seg.text}
            </a>
          );
        }
        return (
          <span
            key={i}
            className={cls || undefined}
            data-fg={seg.color ? "true" : undefined}
            data-bg={seg.background ? "true" : undefined}
            style={style}
          >
            {seg.text}
          </span>
        );
      })}
    </span>
  );
}

const AVATAR_MEDIA_RE = /^files\/[0-9a-f]{64}\.[a-zA-Z0-9]{1,10}$/;

function PersonAvatarImg({ src, alt }: { src: string; alt: string }) {
  const isMedia = AVATAR_MEDIA_RE.test(src);
  const resolved = useEtudeSrc(isMedia ? "/media/" + src : "");
  const imgSrc = isMedia ? resolved : /^https?:\/\//i.test(src) ? src : "";
  if (!imgSrc) return null;
  return <img className="db-person-img" src={imgSrc} alt={alt} draggable={false} />;
}

export function PersonChip({ db, id, onRemove }: { db: DatabaseDoc; id: string; onRemove?: () => void }) {
  const info = personLabel(db, id);
  const hasPhoto = Boolean(info.avatar && (AVATAR_MEDIA_RE.test(info.avatar) || /^https?:\/\//i.test(info.avatar)));
  return (
    <span className="db-person" title={info.email ? `${info.name} (${info.email})` : info.name}>
      <span className="db-person-avatar" style={{ "--tone": tone(info.color) } as CSSProperties}>
        {hasPhoto ? <PersonAvatarImg src={info.avatar!} alt={info.name} /> : info.initials}
      </span>
      <span className="db-person-name">{info.name}</span>
      {onRemove && (
        <button
          type="button"
          className="db-person-remove"
          aria-label={dt("remove") + " " + info.name}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <X size={12} />
        </button>
      )}
    </span>
  );
}

function isVerificationObj(v: unknown): v is DatabaseVerification | ResolvedVerification {
  return typeof v === "object" && v !== null && !Array.isArray(v) && "state" in v;
}

function VerificationBadge({ raw, resolved, db }: { raw: unknown; resolved: unknown; db: DatabaseDoc }) {
  const v = isVerificationObj(resolved) ? resolved : isVerificationObj(raw) ? raw : undefined;
  const state = v && "status" in v && (v.status === "verified" || v.status === "expired" || v.status === "unverified")
    ? v.status
    : verificationStatus(raw as CellValue | undefined);
  const byId =
    v && "verifiedById" in v && typeof v.verifiedById === "string"
      ? v.verifiedById
      : typeof v?.verifiedBy === "string"
        ? v.verifiedBy
        : undefined;
  const byName =
    v && "verifiedBy" in v && typeof v.verifiedBy === "string"
      ? "verifiedById" in v
        ? v.verifiedBy
        : personLabel(db, v.verifiedBy).name
      : byId
        ? personLabel(db, byId).name
        : undefined;
  const expiryText = v?.end
    ? formatDateValue(v.end, { type: "date", dateFormat: "short", timeZone: localTimeZone() }, activeLocale())
    : state === "verified"
      ? dt("indefinitely")
      : "";
  const tooltip = [
    dt(state),
    byName ? `${dt("verifiedBy")}: ${byName}` : "",
    v?.end ? `${dt("expires")}: ${expiryText}` : state === "verified" ? expiryText : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <span className="db-verify" data-state={state} title={tooltip}>
      {state === "verified" ? (
        <BadgeCheck size={14} aria-hidden />
      ) : state === "expired" ? (
        <ShieldAlert size={14} aria-hidden />
      ) : (
        <ShieldOff size={13} aria-hidden />
      )}
      <span>{dt(state)}</span>
    </span>
  );
}

function ButtonCell({ row, p, onTrigger }: { row: DatabaseRow; p: DatabaseProperty; onTrigger?: () => void }) {
  const { db, readonly, runButton } = useDb("cells");
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);
  const disabled = readonly || !!db.locked || running;
  return (
    <button
      type="button"
      className="db-btn-cell"
      disabled={disabled}
      data-done={done || undefined}
      style={p.buttonColor ? ({ "--tone": tone(p.buttonColor) } as CSSProperties) : undefined}
      onClick={async (e) => {
        e.stopPropagation();
        if (disabled) return;
        setRunning(true);
        try {
          if (onTrigger) onTrigger();
          else await runButton(row, p);
          setDone(true);
          if (timerRef.current) clearTimeout(timerRef.current);
          timerRef.current = setTimeout(() => setDone(false), 650);
        } catch (err) {
          message(err);
        } finally {
          setRunning(false);
        }
      }}
    >
      {done ? <Check size={14} aria-hidden /> : <MousePointerClick size={14} aria-hidden />}
      <span>{p.buttonLabel || p.name}</span>
    </button>
  );
}

export function Pill({ option: o }: { option: DatabaseOption }) {
  return (
    <span className="db-pill" data-status={!!o.group} style={{ "--tone": tone(o.color) } as CSSProperties}>
      <span>{o.name}</span>
    </span>
  );
}

export function Media({ file, fit = "cover", preview = false }: { file: string; fit?: "cover" | "contain"; preview?: boolean }) {
  const src = useEtudeSrc("/media/" + file);
  const thumb = isImage(file) ? (
    <img draggable={false} alt="" src={src} style={{ objectFit: fit }} />
  ) : (
    <>
      <File size={15} />
      {file.slice(-8)}
    </>
  );
  return preview ? (
    <>{thumb}</>
  ) : (
    <a className="db-file" href={src} target="_blank" rel="noopener noreferrer" title={file} onClick={(e) => e.stopPropagation()}>
      {thumb}
    </a>
  );
}

export function dateValue(value: unknown): DatabaseDate | undefined {
  if (typeof value === "string" && isDatabaseDate(value)) return { start: value };
  if (value && typeof value === "object" && !Array.isArray(value) && !("state" in value) && !("__rich" in value) && "start" in value && typeof value.start === "string") {
    return value as DatabaseDate;
  }
}

export function DateText({ date, done, p }: { date: DatabaseDate; done: boolean; p?: DatabaseProperty }) {
  const today = dayKey();
  const tz = date.timeZone ?? p?.timeZone ?? (date.start.includes("T") ? localTimeZone() : undefined);
  const propCfg: Partial<DatabaseProperty> = {
    type: "date",
    dateFormat: p?.dateFormat ?? "short",
    timeFormat: p?.timeFormat,
    ...(tz ? { timeZone: tz } : {}),
  };
  const formatted = formatDateValue(date, propCfg, activeLocale());
  const rawTitle = date.start + (date.end ? " → " + date.end : "");
  const overdue = !done && (date.end ?? date.start).slice(0, 10) < today;
  const hasRemind = Boolean(date.remind && date.remind !== "none");
  return (
    <span className={overdue ? "db-overdue" : ""} title={rawTitle}>
      {formatted}
      {hasRemind && <Bell className="db-date-remind" size={11} aria-label={dt("remind")} />}
    </span>
  );
}

function formatIsoSafe(value: unknown, p: DatabaseProperty, locale: string): { text: string; title: string } {
  if (typeof value === "string" && isDatabaseDate(value)) {
    const formatted = formatDateValue(
      value,
      { type: "date", dateFormat: p.dateFormat ?? "short", timeFormat: p.timeFormat, timeZone: p.timeZone ?? (value.includes("T") ? localTimeZone() : undefined) },
      locale,
    );
    return { text: formatted, title: value };
  }
  const range = dateValue(value);
  if (range) {
    const formatted = formatDateValue(
      range,
      { type: "date", dateFormat: p.dateFormat ?? "short", timeFormat: p.timeFormat, timeZone: range.timeZone ?? p.timeZone ?? (range.start.includes("T") ? localTimeZone() : undefined) },
      locale,
    );
    return { text: formatted, title: range.start + (range.end ? " → " + range.end : "") };
  }
  if (Array.isArray(value)) {
    const formatted = value.map((item) => {
      if (typeof item === "string" && isDatabaseDate(item)) {
        return formatDateValue(item, { type: "date", dateFormat: "short", timeZone: item.includes("T") ? localTimeZone() : undefined }, locale);
      }
      const d = dateValue(item);
      if (d) return formatDateValue(d, { type: "date", dateFormat: "short", timeZone: d.start.includes("T") ? localTimeZone() : undefined }, locale);
      return formatValue(p, item, locale);
    });
    const text = formatted.join(", ");
    return { text, title: text };
  }
  const text = formatValue(p, value, locale);
  return { text, title: text };
}

function relationMeta(targetDb: DatabaseDoc, targetRow: DatabaseRow, propIds: readonly string[], locale: string): string {
  const parts: string[] = [];
  for (const propId of propIds) {
    const prop = targetDb.properties.find((x) => x.id === propId);
    if (!prop || prop.type === "title") continue;
    const raw = targetRow.props[prop.id];
    if (raw == null || raw === "" || (Array.isArray(raw) && !raw.length)) continue;
    if (prop.options) {
      const names = (Array.isArray(raw) ? raw : [raw])
        .map((id) => findOption(prop, id)?.name)
        .filter(Boolean);
      if (names.length) parts.push(names.join(", "));
    } else if (prop.type === "date") {
      const d = dateValue(raw);
      if (d) parts.push(formatDateValue(d, { ...prop, dateFormat: prop.dateFormat ?? "short" }, locale));
    } else if (prop.type === "person") {
      parts.push(strings(raw).map((id) => personLabel(targetDb, id).name).join(", "));
    } else {
      parts.push(formatValue(prop, raw, locale));
    }
  }
  return parts.filter(Boolean).join(" · ");
}

export function rowUrl(note: string, row: string) {
  return "/notes?id=" + encodeURIComponent(note) + "&row=" + encodeURIComponent(row);
}

export async function copyLink(id: string, row: string) {
  return navigator.clipboard.writeText(new URL(withBase(rowUrl(id, row)), location.href).href);
}

// Cells share an index only while their resolved, immutable target is the same document.
const relationIndexes = new WeakMap<DatabaseDoc, Map<string, DatabaseRow>>();
function relationRow(db: DatabaseDoc, id: string) {
  let rows = relationIndexes.get(db);
  if (!rows) {
    rows = new Map();
    for (const row of db.rows) rows.set(row.id, row);
    relationIndexes.set(db, rows);
  }
  return rows.get(id);
}

type CellProps = { p: DatabaseProperty; row: DatabaseRow };
export function Value({
  p,
  row,
  passive = false,
  compact = false,
  showLabel = false,
  onTrigger,
}: CellProps & { passive?: boolean; compact?: boolean; showLabel?: boolean; onTrigger?: () => void }) {
  const { db, note, target, result, open } = useDb("cells");
  const raw = row.props[p.id];
  const v = isComputed(p.type) ? result?.values?.[row.id]?.[p.id] : raw;
  const keyPrefix = showLabel && isAmbiguousScalar(p) ? <span className="db-badge-key">{p.name}</span> : null;

  if (p.type === "button") {
    return <ButtonCell row={row} p={p} onTrigger={onTrigger} />;
  }
  if (p.type === "verification") {
    return <VerificationBadge raw={raw} resolved={result?.values?.[row.id]?.[p.id]} db={db} />;
  }
  if (p.type === "checkbox") {
    return (
      <>
        {keyPrefix}
        <span className="db-check" data-on={!!v}>
          {!!v && <Check size={13} strokeWidth={3} />}
        </span>
      </>
    );
  }
  if (p.type === "status" && p.statusShowAs === "checkbox") {
    const opt = findOption(p, raw);
    const group = opt?.group ?? "todo";
    return (
      <span
        className="db-check db-status-check"
        data-state={group}
        data-on={group === "complete"}
        title={opt?.name ?? p.name}
        style={opt ? ({ "--tone": tone(opt.color) } as CSSProperties) : undefined}
      >
        {group === "complete" && <Check size={13} strokeWidth={3} />}
        {group === "in_progress" && <span className="db-check-dot" />}
      </span>
    );
  }
  if (p.type === "person") {
    const ids = strings(raw);
    if (!ids.length) return null;
    return (
      <>
        {ids.map((id) => (
          <PersonChip key={id} db={db} id={id} />
        ))}
      </>
    );
  }
  if (p.type === "created_by" || p.type === "last_edited_by") {
    const id = p.type === "created_by" ? row.createdBy : row.updatedBy;
    if (!id) return null;
    return <PersonChip db={db} id={id} />;
  }
  if (v == null || v === "") return null;
  if (p.options) {
    return (
      <>
        {(Array.isArray(raw) ? raw : [raw]).map((id) => {
          const o = findOption(p, id);
          return o && <Pill key={o.id} option={o} />;
        })}
      </>
    );
  }
  if (p.type === "files") {
    return (
      <>
        {strings(raw).map((file) => (
          <Media file={file} key={file} />
        ))}
      </>
    );
  }
  if (p.type === "relation") {
    const db2 = target(p);
    const shownProps = p.showProperties?.length ? p.showProperties : undefined;
    return (
      <>
        {strings(raw).map((id) => {
          const r = db2 && relationRow(db2, id);
          const name = r && db2 ? rowTitle(db2, r) || dt("untitled") : dt("unavailable");
          const dest = !p.databaseId || p.databaseId === "self" ? note.id : p.databaseId;
          const extra = shownProps && r && db2 && !compact ? relationMeta(db2, r, shownProps, activeLocale()) : "";
          const content = extra ? (
            <>
              <span>{name}</span>
              <span className="db-rel-meta">{extra}</span>
            </>
          ) : (
            name
          );
          return passive || !r ? (
            <span key={id} className={extra ? "db-rel-pill" : undefined}>
              {content}
            </span>
          ) : (
            <a
              key={id}
              className={extra ? "db-rel-pill" : undefined}
              href={withBase(rowUrl(dest, id))}
              onClick={(e) => {
                e.stopPropagation();
                if (e.metaKey || e.ctrlKey) return;
                e.preventDefault();
                if (dest === note.id) open(id);
                else navigate(rowUrl(dest, id));
              }}
            >
              {content}
            </a>
          );
        })}
      </>
    );
  }
  if (p.type === "date") {
    const date = dateValue(v);
    const done = db.properties.some(
      (prop) => prop.type === "status" && findOption(prop, row.props[prop.id])?.group === "complete",
    );
    return date ? <DateText date={date} done={done} p={p} /> : null;
  }
  if (p.type === "created_time" || p.type === "last_edited_time") {
    const rawIso = String(v);
    const formatted = formatDateValue(
      rawIso,
      { ...p, timeZone: p.timeZone ?? localTimeZone() },
      activeLocale(),
    );
    return (
      <>
        {keyPrefix}
        <span title={rawIso}>{formatted}</span>
      </>
    );
  }
  if (p.type === "unique_id") {
    const text = formatValue(p, v, activeLocale());
    return (
      <>
        {keyPrefix}
        <span className="db-uid" title={text}>
          {text}
        </span>
      </>
    );
  }
  if (p.type === "formula" && isFormulaRichText(v)) {
    return (
      <>
        {keyPrefix}
        <FormulaRichView value={v} />
      </>
    );
  }

  const locale = activeLocale();
  const err = result?.errors?.[row.id]?.[p.id];
  const { text, title: tooltip } = p.type === "formula" || p.type === "rollup"
    ? formatIsoSafe(v, p, locale)
    : (() => {
      const formatted = formatValue(p, v, locale);
      return { text: formatted, title: formatted };
    })();

  if ((p.type === "number" || p.type === "rollup" || p.type === "formula") && p.display && p.display !== "number" && typeof v === "number") {
    const amount = Math.max(0, Math.min(1, Number(v) / (p.max || 100)));
    return (
      <>
        {keyPrefix}
        <span
          className={"db-progress db-" + p.display}
          title={text}
          style={{ "--amount": amount, "--tone": tone(p.color) } as CSSProperties}
        >
          <i />
          {p.showNumber !== false && text}
        </span>
      </>
    );
  }
  if (!passive && (p.type === "email" || p.type === "phone" || p.type === "url")) {
    const hasControl = /[\u0000-\u001f\u007f]/.test(text);
    const clean = text.trim();
    if (!hasControl && clean) {
      if (p.type === "email") {
        return (
          <a href={"mailto:" + clean} onClick={(e) => e.stopPropagation()}>
            {text}
          </a>
        );
      }
      if (p.type === "phone") {
        return (
          <a href={"tel:" + clean} onClick={(e) => e.stopPropagation()}>
            {text}
          </a>
        );
      }
      const trimmed = text.trim();
      const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed);
      const isProtoRel = /^\/[\\/]|^\\/.test(trimmed);
      const safeUrl = isProtoRel ? null : /^https?:\/\//i.test(trimmed) ? trimmed : !hasScheme ? "https://" + trimmed : null;
      if (safeUrl) {
        return (
          <a href={safeUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
            {text}
          </a>
        );
      }
    }
  }
  return (
    <>
      {keyPrefix}
      <span className={err ? "db-overdue" : ""} title={err?.error ?? tooltip}>
        {text}
      </span>
    </>
  );
}

type FieldProps = {
  p: DatabaseProperty;
  value?: CellValue;
  change: (v: CellValue) => void;
  close: () => void;
  row?: DatabaseRow;
  useVerifyAction?: boolean;
};

/** Every row that already contains `rowId` as a sub-item, at any depth, plus the row itself. */
export function subitemAncestors(db: DatabaseDoc, rowId: string): Set<string> {
  const blocked = new Set([rowId]);
  const cfg = db.subitems;
  if (!cfg) return blocked;
  const byId = new Map<string, DatabaseRow>();
  const listedBy = new Map<string, string[]>();
  for (const row of db.rows) {
    byId.set(row.id, row);
    if (row.archived) continue;
    for (const child of strings(row.props[cfg.childPropertyId])) {
      const parents = listedBy.get(child);
      if (parents) parents.push(row.id);
      else listedBy.set(child, [row.id]);
    }
  }
  const above = (id: string) => strings(byId.get(id)?.props[cfg.parentPropertyId]);
  for (const id of blocked) for (const parent of above(id)) blocked.add(parent);
  for (const id of blocked) for (const parent of listedBy.get(id) ?? []) blocked.add(parent);
  return blocked;
}

/** The value a row holds now, for work that finishes after the row may have changed. */
function useCurrentIds(props: Pick<FieldProps, "p" | "row" | "useVerifyAction">, shown: string[]) {
  const cells = useDb("cells");
  const latest = useRef(shown);
  latest.current = shown;
  const { p, row, useVerifyAction: saved } = props;
  return () => {
    const now = saved && row ? cells.db.rows.find((r) => r.id === row.id) : undefined;
    return now ? strings(now.props[p.id]) : latest.current;
  };
}

function Choices({ p, value, change, close, row, useVerifyAction }: FieldProps) {
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const { db, update, mutate, create, property, target, readonly, actor } = useDb();
  const isRelation = p.type === "relation";
  const singleRelation = isRelation && p.limit === 1;
  const multi = p.type === "multi_select" || isRelation;
  const selectedIds = multi ? strings(value) : value != null ? [String(value)] : [];
  const selectedSet = new Set(selectedIds);
  const currentIds = useCurrentIds({ p, row, useVerifyAction }, selectedIds);

  const subCfg =
    isRelation && db.subitems?.enabled && row && db.rows.some((r) => r.id === row.id) ? db.subitems : undefined;
  const isSubParentProp = !!subCfg && p.id === subCfg.parentPropertyId;
  const isSubChildProp = !!subCfg && p.id === subCfg.childPropertyId;

  const rowId = row?.id;
  const excludedSubIds = useMemo(() => {
    if (!rowId) return null;
    if (isSubParentProp) return new Set([rowId, ...subitemDescendants(db, [rowId])]);
    return isSubChildProp ? subitemAncestors(db, rowId) : null;
  }, [db, rowId, isSubParentProp, isSubChildProp]);

  const choose = (id: string) => {
    if (subCfg && row && isSubParentProp) {
      const nextParentId = selectedIds.includes(id) ? null : id;
      const ok = mutate((d) => {
        const beforeChild = d.rows.find((r) => r.id === row.id);
        const next = setRowParent(d, row.id, nextParentId);
        return {
          doc: next,
          editedRows: [{ rowId: row.id, changedProps: [subCfg.parentPropertyId], beforeRow: beforeChild }],
        };
      });
      if (ok) close();
      return;
    }
    if (subCfg && row && isSubChildProp) {
      const unlink = selectedIds.includes(id);
      if (!unlink && wouldCreateSubitemCycle(db, id, row.id)) {
        message(new Error("Cannot make an item a sub-item of itself or one of its descendants"));
        return;
      }
      mutate((d) => {
        const beforeChild = d.rows.find((r) => r.id === id);
        const beforeParent = d.rows.find((r) => r.id === row.id);
        const next = setRowParent(d, id, unlink ? null : row.id);
        return {
          doc: next,
          editedRows: [
            { rowId: id, changedProps: [subCfg.parentPropertyId], beforeRow: beforeChild },
            { rowId: row.id, changedProps: [subCfg.childPropertyId], beforeRow: beforeParent },
          ],
        };
      });
      return;
    }
    if (singleRelation) {
      change(selectedIds.includes(id) ? [] : [id]);
      close();
      return;
    }
    if (multi) {
      change(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);
    } else {
      change(id === value ? null : id);
      close();
    }
  };

  const related = isRelation ? target(p) : undefined;
  const options: DatabaseOption[] = useMemo(() => related
    ? related.rows
        .filter((r) => !r.archived)
        .map((r) => ({ id: r.id, name: rowTitle(related, r) || dt("untitled"), color: "grey" }))
    : p.options ?? [], [related, p.options]);
  const trimmed = q.trim();
  const shown = options.filter((o) => o.name.toLowerCase().includes(trimmed.toLowerCase()));
  const selectedOptions = isRelation ? options.filter((o) => selectedSet.has(o.id)) : [];
  const availableOptions = isRelation
    ? shown.filter((o) => !selectedSet.has(o.id) && !excludedSubIds?.has(o.id))
    : shown;

  const createOption = () => {
    if (!trimmed || !p.options) return;
    const o = { id: databaseId(), name: trimmed, color: colors[(options.length + 1) % colors.length], group: "todo" as const };
    const add = (doc: DatabaseDoc) =>
      editProperty(doc, p.id, { options: [...(doc.properties.find((x) => x.id === p.id)?.options ?? []), o] });
    if (update(add)) {
      choose(o.id);
      setQ("");
    }
  };

  const canCreateTargetRow = isRelation && !readonly && related && !related.locked;
  const createRelatedPage = async () => {
    if (!canCreateTargetRow || !related || creating) return;
    const titleProp = related.properties.find((x) => x.type === "title");
    if (!titleProp) return;
    const pageTitle = trimmed || dt("untitled");
    const isSelf = !p.databaseId || p.databaseId === "self";
    setCreating(true);
    try {
      if (isSelf) {
        const createdId = create({ [titleProp.id]: pageTitle }, undefined, { open: false });
        if (createdId) {
          if (subCfg && row && isSubParentProp) {
            mutate((d) => setRowParent(d, row.id, createdId));
          } else if (subCfg && row && isSubChildProp) {
            mutate((d) => setRowParent(d, createdId, row.id));
          } else {
            change(singleRelation ? [createdId] : [...currentIds(), createdId]);
          }
          setQ("");
          if (singleRelation) close();
        }
      } else if (p.databaseId) {
        const newId = databaseId();
        const updatedNote = await api.databaseChange(p.databaseId, "rows", "POST", {
          id: newId,
          props: { [titleProp.id]: pageTitle },
          ...(actor ? { actor } : {}),
        });
        window.dispatchEvent(new CustomEvent(DATABASE_CHANGED, { detail: { note: updatedNote } }));
        change(singleRelation ? [newId] : [...currentIds(), newId]);
        setQ("");
        if (singleRelation) close();
      }
    } catch (err) {
      message(err);
    } finally {
      setCreating(false);
    }
  };

  const exactOptionMatch = Boolean(trimmed && shown.some((o) => o.name.toLowerCase() === trimmed.toLowerCase()));
  const showNewPageAction = canCreateTargetRow && (!db.locked) && (!exactOptionMatch || !trimmed);

  return (
    <>
      <input
        autoFocus
        placeholder={dt(p.options ? "findOrCreate" : "search")}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (isRelation) {
              if (availableOptions.length) choose(availableOptions[0].id);
              else if (trimmed && canCreateTargetRow) void createRelatedPage();
            } else if (shown.length) {
              choose(shown[0].id);
            } else {
              createOption();
            }
          }
        }}
      />
      {isRelation && selectedOptions.length > 0 && (
        <div className="db-rel-section">
          <div className="db-label">{dt("selected")}</div>
          <div className="db-options">
            {selectedOptions.map((o) => (
              <div key={o.id} className="db-line db-rel-selected">
                <ArrowUpRight size={14} className="db-muted" />
                <span className="db-grow truncate">{o.name}</span>
                <button type="button" title={dt("remove")} onClick={() => choose(o.id)}>
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
          <hr className="db-sep" />
        </div>
      )}
      {isRelation && <div className="db-label">{dt("add")}</div>}
      <div className="db-options">
        {(isRelation ? availableOptions : shown).map((o) => (
          <button type="button" className="db-action" key={o.id} onClick={() => choose(o.id)}>
            {related ? (
              <>
                <ArrowUpRight size={14} />
                <span className="truncate">{o.name}</span>
              </>
            ) : (
              <Pill option={o} />
            )}
            {selectedSet.has(o.id) && <Check className="ml-auto" size={16} />}
          </button>
        ))}
      </div>
      {p.options && trimmed && !exactOptionMatch && (
        <button type="button" className="db-action" onClick={createOption}>
          <Plus size={16} />
          {trimmed}
        </button>
      )}
      {showNewPageAction && (
        <button type="button" className="db-action" disabled={creating} onClick={() => void createRelatedPage()}>
          <Plus size={15} />
          {trimmed ? `${dt("newPage")}: ${trimmed}` : dt("newPage")}
        </button>
      )}
      {!(isRelation ? availableOptions.length : shown.length) && !p.options && !showNewPageAction && (
        <small>{dt("noResults")}</small>
      )}
      <button
        type="button"
        className="db-action"
        onClick={() => {
          close();
          property(p);
        }}
      >
        <Pencil size={14} />
        {dt("editProperty")}
      </button>
    </>
  );
}

function PersonField({ p, value, change, close }: FieldProps) {
  const { db, actor, addPersonOption, property } = useDb();
  const [q, setQ] = useState("");
  const selectedIds = strings(value);
  const selectedSet = new Set(selectedIds);
  const single = p.limit === 1;

  const choose = (id: string) => {
    if (single) {
      change(selectedIds.includes(id) ? [] : [id]);
      close();
      return;
    }
    change(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);
  };

  const trimmed = q.trim();
  const lower = trimmed.toLowerCase();

  // Build deduplicated directory with current actor pinned at top.
  const directory: { id: string; isMe: boolean }[] = [];
  const seen = new Set<string>();
  if (actor) {
    directory.push({ id: actor, isMe: true });
    seen.add(actor);
  }
  for (const person of db.people ?? []) {
    if (seen.has(person.id)) continue;
    seen.add(person.id);
    directory.push({ id: person.id, isMe: false });
  }
  for (const id of selectedIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    directory.push({ id, isMe: false });
  }

  const shown = directory.filter((entry) => {
    if (!lower) return true;
    const info = personLabel(db, entry.id);
    return (
      info.name.toLowerCase().includes(lower)
      || (info.email?.toLowerCase().includes(lower) ?? false)
      || (entry.isMe && "me".includes(lower))
    );
  });

  const exactMatch = Boolean(
    trimmed && directory.some((entry) => personLabel(db, entry.id).name.toLowerCase() === lower),
  );

  const createPerson = () => {
    if (!trimmed) return;
    const created = addPersonOption(trimmed);
    if (single) {
      change([created.id]);
      close();
    } else {
      change(selectedIds.includes(created.id) ? selectedIds : [...selectedIds, created.id]);
      setQ("");
    }
  };

  return (
    <>
      {selectedIds.length > 0 && (
        <div className="db-person-chips">
          {selectedIds.map((id) => (
            <PersonChip
              key={id}
              db={db}
              id={id}
              onRemove={() => change(selectedIds.filter((x) => x !== id))}
            />
          ))}
        </div>
      )}
      <input
        autoFocus
        placeholder={dt("findOrAddPerson")}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (shown.length && (!trimmed || exactMatch)) choose(shown[0].id);
            else if (trimmed) createPerson();
          }
        }}
      />
      <div className="db-options">
        {shown.map((entry) => {
          const info = personLabel(db, entry.id);
          return (
            <button type="button" className="db-action" key={entry.id} onClick={() => choose(entry.id)}>
              <span className="db-person-avatar" style={{ "--tone": tone(info.color) } as CSSProperties}>
                {info.initials}
              </span>
              <span className="db-grow truncate">
                {info.name}
                {info.email && <small>{info.email}</small>}
              </span>
              {entry.isMe && <span className="db-person-me">{dt("me")}</span>}
              {selectedSet.has(entry.id) && <Check className="ml-auto" size={16} />}
            </button>
          );
        })}
        {!shown.length && !trimmed && <small>{dt("noResults")}</small>}
      </div>
      {trimmed && !exactMatch && (
        <button type="button" className="db-action" onClick={createPerson}>
          <UserPlus size={15} />
          {dt("addPerson")}: {trimmed}
        </button>
      )}
      <button
        type="button"
        className="db-action"
        onClick={() => {
          close();
          property(p);
        }}
      >
        <Pencil size={14} />
        {dt("editProperty")}
      </button>
    </>
  );
}

function VerificationField({ p, value, change, close, row, useVerifyAction }: FieldProps) {
  const { db, actor, verify } = useDb();
  const current = isVerificationObj(value) ? value : undefined;
  const status = verificationStatus(current);
  const defaultPreset = p.verificationDefaultDays != null && VERIFY_PRESET_VALUES.has(String(p.verificationDefaultDays))
    ? String(p.verificationDefaultDays)
    : p.verificationDefaultDays === null
      ? "none"
      : "90";
  const [preset, setPreset] = useState(defaultPreset);
  const [customEnd, setCustomEnd] = useState(() =>
    current?.end ? verifyEndToDateInput(current.end) : shift(dayKey(), 30),
  );

  const byName = current?.verifiedBy ? personLabel(db, current.verifiedBy).name : undefined;
  const formattedEnd = current?.end
    ? formatDateValue(current.end, { type: "date", dateFormat: "short", timeZone: localTimeZone() }, activeLocale())
    : "";

  const applyVerify = () => {
    const isCustom = preset === "custom";
    const days = preset === "none" ? null : isCustom ? undefined : Number(preset);
    const endIso = isCustom && customEnd ? toVerifyEndIso(customEnd) : undefined;
    if (useVerifyAction && row) {
      verify(row, p, isCustom ? { state: "verified", end: endIso ?? null } : { state: "verified", days });
    } else {
      const nowIso = new Date().toISOString();
      const computedEnd = isCustom
        ? endIso ?? null
        : days === null || days === undefined
          ? null
          : new Date(Date.now() + days * 86_400_000).toISOString();
      change({
        state: "verified",
        ...(actor ? { verifiedBy: actor } : {}),
        start: nowIso,
        end: computedEnd,
      });
    }
    close();
  };

  const removeVerify = () => {
    if (useVerifyAction && row) {
      verify(row, p, { state: "unverified" });
    } else {
      change({ state: "unverified" });
    }
    close();
  };

  return (
    <div className="db-verify-pop">
      <div className="db-verify-summary">
        <VerificationBadge raw={value} resolved={undefined} db={db} />
        {byName && <small>{dt("verifiedBy")}: {byName}</small>}
        {status !== "unverified" && (
          <small>{current?.end ? `${dt("expires")}: ${formattedEnd}` : dt("indefinitely")}</small>
        )}
      </div>
      <label>
        {dt("duration")}
        <MenuSelect
          name={dt("duration")}
          value={preset}
          options={VERIFY_PRESETS.map((item) => ({
            value: item.value,
            label: dt(item.key),
          }))}
          change={setPreset}
        />
      </label>
      {preset === "custom" && (
        <label>
          {dt("expires")}
          <input type="date" min={dayKey()} value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} />
        </label>
      )}
      <div className="db-line db-end">
        {status !== "unverified" && (
          <button type="button" className="db-danger mr-auto" onClick={removeVerify}>
            {dt("removeVerification")}
          </button>
        )}
        <button
          type="button"
          className="db-primary"
          disabled={preset === "custom" && (!customEnd || customEnd < dayKey())}
          onClick={applyVerify}
        >
          {dt(status === "unverified" ? "verify" : "reverify")}
        </button>
      </div>
    </div>
  );
}

function DateField({ p, value, change, close }: FieldProps) {
  const date = dateValue(value);
  const [start, setStart] = useState(date?.start ?? "");
  const [hasEnd, setHasEnd] = useState(Boolean(date?.end));
  const [end, setEnd] = useState(date?.end ?? "");
  const [time, setTime] = useState(date?.includeTime ?? !!start.includes("T"));
  const [remind, setRemind] = useState<DatabaseDateRemind>(date?.remind ?? "none");
  const [timeZone, setTimeZone] = useState(date?.timeZone ?? "");

  const fmt = (s: string, withTime = time) =>
    s && withTime ? (s.includes("T") ? s.slice(0, 16) : s + "T09:00") : s.slice(0, 10);
  const type = time ? "datetime-local" : "date";

  const localTz = localTimeZone();
  const tzOptions = [
    { value: "", label: `${dt("default")} (${localTz})` },
    ...[...new Set([...COMMON_TIMEZONES, ...(timeZone && !COMMON_TIMEZONES.includes(timeZone as (typeof COMMON_TIMEZONES)[number]) ? [timeZone] : [])])].map(
      (tz) => ({ value: tz, label: tz }),
    ),
  ];

  const effectiveEnd = hasEnd ? end : "";
  const invalidRange = Boolean(effectiveEnd && fmt(start) > fmt(effectiveEnd));

  return (
    <>
      <label>
        {p.name}
        <input autoFocus type={type} value={fmt(start)} onChange={(e) => setStart(e.target.value)} />
      </label>
      <label>
        <input
          type="checkbox"
          checked={hasEnd}
          onChange={(e) => {
            setHasEnd(e.target.checked);
            if (!e.target.checked) setEnd("");
            else if (!end && start) setEnd(fmt(start));
          }}
        />
        {dt("endDate")}
      </label>
      {hasEnd && (
        <label>
          {dt("end")}
          <input type={type} min={fmt(start)} value={fmt(end)} onChange={(e) => setEnd(e.target.value)} />
        </label>
      )}
      <label>
        <input
          type="checkbox"
          checked={time}
          onChange={() => {
            const nextTime = !time;
            setTime(nextTime);
            setStart(fmt(start, nextTime));
            if (hasEnd) setEnd(fmt(end, nextTime));
          }}
        />
        {dt("includeTime")}
      </label>
      <label>
        {dt("remind")}
        <MenuSelect
          name={dt("remind")}
          value={remind}
          options={DATE_REMINDS.map((r) => ({ value: r, label: dt(REMIND_KEYS[r]) }))}
          change={(next) => setRemind(next as DatabaseDateRemind)}
        />
      </label>
      {time && (
        <label>
          {dt("timeZone")}
          <MenuSelect name={dt("timeZone")} value={timeZone} options={tzOptions} change={setTimeZone} />
        </label>
      )}
      <div className="db-line db-end">
        <button
          type="button"
          onClick={() => {
            change(null);
            close();
          }}
        >
          {dt("clear")}
        </button>
        <button
          type="button"
          className="db-primary"
          disabled={!start || invalidRange}
          onClick={() => {
            const next: DatabaseDate = {
              start: fmt(start),
              ...(effectiveEnd ? { end: fmt(effectiveEnd) } : {}),
              ...(time ? { includeTime: true } : { includeTime: false }),
              ...(remind !== "none" ? { remind } : {}),
              ...(time && timeZone ? { timeZone } : {}),
            };
            change(next);
            close();
          }}
        >
          {dt("apply")}
        </button>
      </div>
    </>
  );
}

export function FilePicker({
  files,
  change,
  cover = false,
  id,
  name,
  current,
}: {
  files: string[];
  current?: () => string[];
  change: (paths: string[]) => void;
  cover?: boolean;
  id?: string;
  name?: string;
}) {
  const { db } = useDb();
  const fallbackId = useId();
  const [busy, setBusy] = useState(false);
  const latest = useRef(files);
  latest.current = files;
  const available = [
    ...new Set(
      db.rows.flatMap((r) => [
        r.cover ?? "",
        ...db.properties.filter((p) => p.type === "files").flatMap((p) => strings(r.props[p.id])),
      ]),
    ),
  ].filter((f) => f.startsWith("files/") && (!cover || isImage(f)) && !files.includes(f));
  return (
    <>
      <label className="db-upload">
        <Plus size={16} />
        {dt("upload")}
        <input
          id={id ?? `db-file-${fallbackId}`}
          name={name ?? "db_file_upload"}
          type="file"
          multiple={!cover}
          disabled={busy}
          accept={cover ? "image/*" : "image/*,video/*,audio/*,application/pdf"}
          onChange={async (e) => {
            const chosen = Array.from(e.target.files ?? []);
            e.target.value = "";
            setBusy(true);
            try {
              const results = await Promise.allSettled(chosen.map((file) => api.uploadMedia(file)));
              const stored = results.flatMap((r) => (r.status === "fulfilled" ? [r.value.file] : []));
              // The list may have changed while the files uploaded.
              if (stored.length) change([...new Set([...(current?.() ?? latest.current), ...stored])]);
              const failed = results.find((r) => r.status === "rejected");
              if (failed) message(failed.reason);
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {files.map((f) => (
        <div className="db-line" key={f}>
          <Media file={f} />
          <span className="truncate">{f.slice(-16)}</span>
          <button type="button" title={dt("remove")} onClick={() => change(files.filter((x) => x !== f))}>
            <X size={15} />
          </button>
        </div>
      ))}
      {!!available.length && (
        <div className="db-options">
          {available.map((f) => (
            <button type="button" key={f} className="db-action" onClick={() => change([...files, f])}>
              <Media file={f} preview />
              {f.slice(-16)}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function FilesField({ value, change, ...props }: FieldProps) {
  const files = strings(value);
  return <FilePicker files={files} change={change} current={useCurrentIds(props, files)} />;
}

export function Field(props: FieldProps) {
  const { p, value, change, close } = props;
  if (p.options || p.type === "relation") return <Choices {...props} />;
  if (p.type === "person") return <PersonField {...props} />;
  if (p.type === "verification") return <VerificationField {...props} />;
  if (p.type === "date") return <DateField {...props} />;
  if (p.type === "files") return <FilesField {...props} />;
  if (p.type === "checkbox") {
    return (
      <>
        {[true, false].map((b) => (
          <button
            type="button"
            key={String(b)}
            className="db-action"
            onClick={() => {
              change(b);
              close();
            }}
          >
            {dt(b ? "is_checked" : "is_unchecked")}
          </button>
        ))}
      </>
    );
  }
  return <TextInput {...props} />;
}

/** Reads a typed number, held to the property's limits. Undefined means the text is not a number. */
export function parseNumber(p: DatabaseProperty, text: string): number | null | undefined {
  if (!text.trim()) return null;
  let n = Number(text);
  if (!Number.isFinite(n)) return undefined;
  if (p.numberMin !== undefined && n < p.numberMin) n = p.numberMin;
  if (p.numberMax !== undefined && n > p.numberMax) n = p.numberMax;
  return n;
}

export function TextInput({ p, value, change, close, tab }: FieldProps & { tab?: (back: boolean) => void }) {
  const [text, setText] = useState(String(value ?? ""));
  const finished = useRef(false);
  const commit = (accept = true) => {
    if (finished.current) return;
    finished.current = true;
    if (accept && text !== String(value ?? "")) {
      if (p.type === "number") {
        const n = parseNumber(p, text);
        if (n !== undefined) change(n);
      } else {
        change(text);
      }
    }
    close();
  };
  const key = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Tab" || e.key === "Escape" || (e.key === "Enter" && !e.shiftKey)) {
      e.preventDefault();
      commit(e.key !== "Escape");
      if (e.key === "Tab") tab?.(e.shiftKey);
    }
  };
  const common = { autoFocus: true, value: text, "aria-label": p.name, onKeyDown: key, onBlur: () => commit() };
  return p.type === "text" ? (
    <textarea {...common} rows={2} onChange={(e) => setText(e.target.value)} />
  ) : (
    <input
      {...common}
      type={p.type === "number" ? "number" : "text"}
      step="any"
      min={p.type === "number" ? p.numberMin : undefined}
      max={p.type === "number" ? p.numberMax : undefined}
      onChange={(e) => setText(e.target.value)}
    />
  );
}

export function Cell({
  p,
  row,
  change,
  empty,
  editing,
  onEditing,
}: CellProps & { change?: (v: CellValue) => void; empty?: boolean; editing?: boolean; onEditing?: (on: boolean) => void }) {
  const { readonly, setCell } = useDb("cells");
  const [local, setLocal] = useState(false);
  const active = editing ?? local;
  const toggle = onEditing ?? setLocal;
  const value = row.props[p.id];
  const apply = change ?? ((v: CellValue) => setCell(row, p, v));
  const visual = <Value p={p} row={row} />;

  if (p.type === "button") return <span className="db-value">{visual}</span>;
  if (isComputed(p.type) || readonly) return <span className="db-value">{visual}</span>;

  if (p.type === "checkbox") {
    return (
      <button
        type="button"
        role="checkbox"
        aria-checked={!!value}
        aria-label={p.name}
        className="db-value"
        onClick={(e) => {
          e.stopPropagation();
          apply(!value);
        }}
      >
        {visual}
      </button>
    );
  }

  if (p.type === "status" && p.statusShowAs === "checkbox") {
    const opt = findOption(p, value);
    const group = opt?.group ?? "todo";
    const completeOpt = p.options?.find((o) => o.group === "complete");
    const defaultNonComplete = p.defaultOptionId && p.options?.find((o) => o.id === p.defaultOptionId && o.group !== "complete");
    const todoOpt = defaultNonComplete || p.options?.find((o) => o.group === "todo") || p.options?.[0];
    return (
      <button
        type="button"
        role="checkbox"
        aria-checked={group === "complete" ? true : group === "in_progress" ? "mixed" : false}
        aria-label={p.name}
        title={opt?.name ?? p.name}
        className="db-value"
        onClick={(e) => {
          e.stopPropagation();
          if (group === "complete") apply(todoOpt?.id ?? null);
          else apply(completeOpt?.id ?? todoOpt?.id ?? null);
        }}
      >
        {visual}
      </button>
    );
  }

  const isEmptyValue =
    p.type === "verification"
      ? false
      : value == null || value === "" || (Array.isArray(value) && !value.length);

  return (
    <Popover open={active} onOpenChange={toggle}>
      <PopoverTrigger asChild>
        <div
          tabIndex={0}
          role="button"
          aria-label={p.name}
          className="db-value"
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              toggle(true);
            }
          }}
        >
          {empty && isEmptyValue ? <span className="db-muted">{dt("empty")}</span> : visual}
          {["url", "phone", "email", "files", "relation"].includes(p.type) && <Pencil className="db-hover" size={13} />}
        </div>
      </PopoverTrigger>
      <ToolPopover
        align="start"
        collisionPadding={10}
        sideOffset={6}
        className="db-ui db-pop"
        onKeyDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <Field
          p={p}
          value={value}
          change={apply}
          close={() => toggle(false)}
          row={row}
          useVerifyAction={!change}
        />
      </ToolPopover>
    </Popover>
  );
}
