import { fmtDate } from "@/lib/i18n";
import { useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { ArrowUpRight, Check, File, Pencil, Plus, X } from "lucide-react";
import { api } from "@/lib/api";
import { useEtudeSrc } from "@/lib/local-url";
import { navigate, withBase } from "@/lib/router";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  databaseId,
  editProperty,
  isComputed,
  rowTitle,
  type DatabaseDate,
  type DatabaseOption,
} from "../../../../src/core/database.ts";
import { formatValue } from "../../../../src/core/database-query.ts";
import {
  useDb,
  dayKey,
  dt,
  shift,
  tone,
  colors,
  strings,
  isImage,
  message,
  type DatabaseDoc,
  type DatabaseProperty,
  type DatabaseRow,
  type CellValue,
} from "./shared";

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
    <a className="db-file" href={src} target="_blank" rel="noreferrer" title={file} onClick={(e) => e.stopPropagation()}>
      {thumb}
    </a>
  );
}
export function dateValue(value: unknown): DatabaseDate | undefined {
  if (typeof value === "string" && /^\d{4}-\d\d-\d\d/.test(value)) return { start: value };
  if (value && typeof value === "object" && "start" in value && typeof value.start === "string") return value as DatabaseDate;
}
function DateText({ date, done }: { date: DatabaseDate; done: boolean }) {
  const today = dayKey();
  const fmt = (value: string) => {
    const key = value.slice(0, 10);
    const d = new Date(key + "T12:00");
    const when =
      key === today
        ? dt("today")
        : key === shift(today, 1)
        ? dt("tomorrow")
        : fmtDate(d, { month: "short", day: "numeric", year: key.slice(0, 4) !== today.slice(0, 4) ? "numeric" : undefined });
    return when + (value.includes("T") && date.includeTime !== false ? " " + value.slice(11, 16) : "");
  };
  return (
    <span className={!done && (date.end ?? date.start).slice(0, 10) < today ? "db-overdue" : ""}>
      {fmt(date.start)}
      {date.end && " – " + fmt(date.end)}
    </span>
  );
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
export function Value({ p, row, passive = false }: CellProps & { passive?: boolean }) {
  const { db, note, target, result, open } = useDb();
  const raw = row.props[p.id];
  const v = isComputed(p.type) ? result.values[row.id]?.[p.id] : raw;
  if (p.type === "checkbox")
    return (
      <span className="db-check" data-on={!!v}>
        {!!v && <Check size={13} strokeWidth={3} />}
      </span>
    );
  if (v == null || v === "") return null;
  if (p.options)
    return (
      <>
        {(Array.isArray(raw) ? raw : [raw]).map((id) => {
          const o = p.options?.find((o) => o.id === id);
          return o && <Pill key={o.id} option={o} />;
        })}
      </>
    );
  if (p.type === "files")
    return (
      <>
        {strings(raw).map((file) => (
          <Media file={file} key={file} />
        ))}
      </>
    );
  if (p.type === "relation") {
    const db2 = target(p);
    return (
      <>
        {strings(raw).map((id) => {
          const r = db2 && relationRow(db2, id);
          const name = r && db2 ? rowTitle(db2, r) || dt("untitled") : dt("unavailable");
          const dest = !p.databaseId || p.databaseId === "self" ? note.id : p.databaseId;
          return passive || !r ? (
            <span key={id}>{name}</span>
          ) : (
            <a
              key={id}
              href={withBase(rowUrl(dest, id))}
              onClick={(e) => {
                e.stopPropagation();
                if (e.metaKey || e.ctrlKey) return;
                e.preventDefault();
                if (dest === note.id) open(id);
                else navigate(rowUrl(dest, id));
              }}
            >
              {name}
            </a>
          );
        })}
      </>
    );
  }
  if (p.type === "date") {
    const date = dateValue(v);
    const done = db.properties.some(
      (prop) => prop.type === "status" && prop.options?.some((o) => o.group === "complete" && o.id === row.props[prop.id])
    );
    return date ? <DateText date={date} done={done} /> : null;
  }
  const text = formatValue(p, v);
  if (p.type === "number" && p.display && p.display !== "number") {
    const amount = Math.max(0, Math.min(1, Number(v) / (p.max || 100)));
    return (
      <span
        className={"db-progress db-" + p.display}
        title={text}
        style={{ "--amount": amount, "--tone": tone(p.color) } as CSSProperties}
      >
        <i />
        {p.showNumber !== false && text}
      </span>
    );
  }
  if (!passive && ["email", "phone", "url"].includes(p.type)) {
    const href =
      p.type === "email"
        ? "mailto:" + text
        : p.type === "phone"
        ? "tel:" + text
        : /^https?:\/\//i.test(text)
        ? text
        : "https://" + text;
    return (
      <a href={href} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
        {text}
      </a>
    );
  }
  const err = result.errors?.[row.id]?.[p.id];
  return (
    <span className={err ? "db-overdue" : ""} title={err?.error ?? text}>
      {text}
    </span>
  );
}

type FieldProps = { p: DatabaseProperty; value?: CellValue; change: (v: CellValue) => void; close: () => void };
function Choices({ p, value, change, close }: FieldProps) {
  const [q, setQ] = useState("");
  const { update, property, target } = useDb();
  const multi = p.type === "multi_select" || p.type === "relation";
  const selected = multi ? strings(value) : [value];
  const choose = (id: string) => {
    if (multi) change(selected.includes(id) ? strings(value).filter((x) => x !== id) : [...strings(value), id]);
    else {
      change(id === value ? null : id);
      close();
    }
  };
  const related = p.type === "relation" ? target(p) : undefined;
  const options: DatabaseOption[] = related
    ? related.rows
        .filter((r) => !r.archived)
        .map((r) => ({ id: r.id, name: rowTitle(related, r) || dt("untitled"), color: "grey" }))
    : p.options ?? [];
  const shown = options.filter((o) => o.name.toLowerCase().includes(q.trim().toLowerCase()));
  const create = () => {
    if (!q.trim() || !p.options) return;
    const o = { id: databaseId(), name: q.trim(), color: colors[(options.length + 1) % colors.length], group: "todo" as const };
    if (update((db) => editProperty(db, p.id, { options: [...options, o] }))) {
      choose(o.id);
      setQ("");
    }
  };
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
            if (shown.length) choose(shown[0].id);
            else create();
          }
        }}
      />
      <div className="db-options">
        {shown.map((o) => (
          <button type="button" className="db-action" key={o.id} onClick={() => choose(o.id)}>
            {related ? (
              <>
                <ArrowUpRight size={14} />
                {o.name}
              </>
            ) : (
              <Pill option={o} />
            )}
            {selected.includes(o.id) && <Check className="ml-auto" size={16} />}
          </button>
        ))}
      </div>
      {p.options && q.trim() && !shown.some((o) => o.name.toLowerCase() === q.trim().toLowerCase()) && (
        <button className="db-action" onClick={create}>
          <Plus size={16} />
          {q}
        </button>
      )}
      {!shown.length && !p.options && <small>{dt("noResults")}</small>}
      <button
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
function DateField({ p, value, change, close }: FieldProps) {
  const date = dateValue(value);
  const [start, setStart] = useState(date?.start ?? "");
  const [end, setEnd] = useState(date?.end ?? "");
  const [time, setTime] = useState(date?.includeTime ?? !!start.includes("T"));
  const fmt = (s: string, t = time) => (s && t ? (s.includes("T") ? s.slice(0, 16) : s + "T09:00") : s.slice(0, 10));
  const type = time ? "datetime-local" : "date";
  return (
    <>
      <label>
        {p.name}
        <input autoFocus type={type} value={fmt(start)} onChange={(e) => setStart(e.target.value)} />
      </label>
      <label>
        {dt("end")}
        <input type={type} min={fmt(start)} value={fmt(end)} onChange={(e) => setEnd(e.target.value)} />
      </label>
      <label>
        <input
          type="checkbox"
          checked={time}
          onChange={() => {
            setTime(!time);
            setStart(fmt(start, !time));
            setEnd(fmt(end, !time));
          }}
        />
        {dt("includeTime")}
      </label>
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
          disabled={!start || (!!end && fmt(start) > fmt(end))}
          onClick={() => {
            change({ start, ...(end ? { end } : {}), includeTime: time });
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
}: {
  files: string[];
  change: (paths: string[]) => void;
  cover?: boolean;
}) {
  const { db } = useDb();
  const [busy, setBusy] = useState(false);
  const available = [
    ...new Set(
      db.rows.flatMap((r) => [
        r.cover ?? "",
        ...db.properties.filter((p) => p.type === "files").flatMap((p) => strings(r.props[p.id])),
      ])
    ),
  ].filter((f) => f.startsWith("files/") && (!cover || isImage(f)) && !files.includes(f));
  return (
    <>
      <label className="db-upload">
        <Plus size={16} />
        {dt("upload")}
        <input
          type="file"
          multiple={!cover}
          disabled={busy}
          accept={cover ? "image/*" : "image/*,video/*,audio/*,application/pdf"}
          onChange={async (e) => {
            const chosen = Array.from(e.target.files ?? []);
            e.target.value = "";
            setBusy(true);
            try {
              const stored = await Promise.all(chosen.map((file) => api.uploadMedia(file)));
              change([...new Set([...files, ...stored.map((m) => m.file)])]);
            } catch (e) {
              message(e);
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
          <button title={dt("remove")} onClick={() => change(files.filter((x) => x !== f))}>
            <X size={15} />
          </button>
        </div>
      ))}
      {!!available.length && (
        <div className="db-options">
          {available.map((f) => (
            <button key={f} className="db-action" onClick={() => change([...files, f])}>
              <Media file={f} preview />
              {f.slice(-16)}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
export function Field(props: FieldProps) {
  const { p, value, change, close } = props;
  if (p.options || p.type === "relation") return <Choices {...props} />;
  if (p.type === "date") return <DateField {...props} />;
  if (p.type === "files") return <FilePicker files={strings(value)} change={change} />;
  if (p.type === "checkbox")
    return (
      <>
        {[true, false].map((b) => (
          <button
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
  return <TextInput {...props} />;
}
export function TextInput({ p, value, change, close, tab }: FieldProps & { tab?: (back: boolean) => void }) {
  const [text, setText] = useState(String(value ?? ""));
  const finished = useRef(false);
  const commit = (accept = true) => {
    if (finished.current) return;
    finished.current = true;
    if (accept && text !== String(value ?? "")) change(p.type === "number" ? (text.trim() ? Number(text) : null) : text);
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
    <input {...common} type={p.type === "number" ? "number" : "text"} step="any" onChange={(e) => setText(e.target.value)} />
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
  const { readonly, setCell } = useDb();
  const [local, setLocal] = useState(false);
  const active = editing ?? local;
  const toggle = onEditing ?? setLocal;
  const value = row.props[p.id];
  const apply = change ?? ((v: CellValue) => setCell(row, p, v));
  const visual = <Value p={p} row={row} />;
  if (isComputed(p.type) || readonly) return <span className="db-value">{visual}</span>;
  if (p.type === "checkbox")
    return (
      <button
        type="button"
        role="checkbox"
        aria-checked={!!value}
        aria-label={p.name}
        className="db-value"
        onClick={() => apply(!value)}
      >
        {visual}
      </button>
    );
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
          {empty && (value == null || value === "" || (Array.isArray(value) && !value.length)) ? (
            <span className="db-muted">{dt("empty")}</span>
          ) : (
            visual
          )}
          {["url", "phone", "email", "files", "relation"].includes(p.type) && <Pencil className="db-hover" size={13} />}
        </div>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={10}
        className="db-ui db-pop"
        onKeyDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <Field p={p} value={value} change={apply} close={() => toggle(false)} />
      </PopoverContent>
    </Popover>
  );
}
