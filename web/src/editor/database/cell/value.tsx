import { useRef, type CSSProperties } from "react";
import { Check } from "lucide-react";
import { navigate, withBase } from "@/lib/router";
import { isComputed, rowTitle } from "../../../../../src/core/database.ts";
import { isFormulaRichText } from "../../../../../src/core/database-formula.ts";
import { formatDateValue, formatValue } from "../../../../../src/core/database-query.ts";
import {
  dt,
  findOption,
  isAmbiguousScalar,
  strings,
  tone,
  useDb,
  type CellValue,
  type DatabaseProperty,
  type DatabaseRow,
} from "../shared";
import { DateText, activeLocale, dateValue, formatIsoSafe, localTimeZone } from "./date-value";
import { ButtonCell, FormulaRichView, Media, PersonChip, Pill, VerificationBadge } from "./rich-value";
import { relationMeta, relationRow, rowUrl } from "./relation-index";

export type CellProps = { p: DatabaseProperty; row: DatabaseRow };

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

export type FieldProps = {
  p: DatabaseProperty;
  value?: CellValue;
  change: (v: CellValue) => void;
  close: () => void;
  row?: DatabaseRow;
  useVerifyAction?: boolean;
};

/** The value a row holds now, for work that finishes after the row may have changed. */
export function useCurrentIds(props: Pick<FieldProps, "p" | "row" | "useVerifyAction">, shown: string[]) {
  const cells = useDb("cells");
  const latest = useRef(shown);
  latest.current = shown;
  const { p, row, useVerifyAction: saved } = props;
  return () => {
    const now = saved && row ? cells.db.rows.find((r) => r.id === row.id) : undefined;
    return now ? strings(now.props[p.id]) : latest.current;
  };
}
