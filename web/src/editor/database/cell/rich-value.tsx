import { useEffect, useRef, useState, type CSSProperties } from "react";
import { BadgeCheck, Check, File, MousePointerClick, ShieldAlert, ShieldOff, X } from "lucide-react";
import { useEtudeSrc } from "@/lib/local-url";
import type { DatabaseOption, DatabaseVerification } from "../../../../../src/core/database.ts";
import type { FormulaRichText } from "../../../../../src/core/database-formula.ts";
import { formatDateValue, type ResolvedVerification } from "../../../../../src/core/database-query.ts";
import { verificationStatus } from "../../../../../src/core/database-structure.ts";
import {
  dt,
  isImage,
  message,
  personLabel,
  tone,
  useDb,
  type CellValue,
  type DatabaseDoc,
  type DatabaseProperty,
  type DatabaseRow,
} from "../shared";
import { activeLocale, localTimeZone } from "./date-value";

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

export function isVerificationObj(v: unknown): v is DatabaseVerification | ResolvedVerification {
  return typeof v === "object" && v !== null && !Array.isArray(v) && "state" in v;
}

export function VerificationBadge({ raw, resolved, db }: { raw: unknown; resolved: unknown; db: DatabaseDoc }) {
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

export function ButtonCell({ row, p, onTrigger }: { row: DatabaseRow; p: DatabaseProperty; onTrigger?: () => void }) {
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
