import {
  type ActionPropValue, AGGREGATIONS, type CellValue, CURRENCIES, type DatabaseActionStep, type DatabaseDate,
  type DatabasePerson, type DatabaseProperty, type DatabaseVerification, DATE_FORMATS, DATE_REMINDS, isComputed, option,
  PROPERTY_TYPES, type PropertyType, statuses, TIME_FORMATS,
} from "./database-types.ts";
import { EtudeError } from "./errors.ts";

export const now = () => new Date().toISOString();

const ID = /^[a-zA-Z0-9_-]{1,128}$/;

export const MAX_ROWS = 50_000;

export const MAX_DELETED_PROPERTIES = 64;

const MEDIA = /^files\/[0-9a-f]{64}\.[a-zA-Z0-9]{1,10}$/;

const COLOR = /^(?:[a-zA-Z][\w-]{0,40}|#(?:[a-fA-F0-9]{3}|[a-fA-F0-9]{6}|[a-fA-F0-9]{8}))$/;

const DAY_OR_TIME = /^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-]\d\d:\d\d)?)?$/;

export const DATE_LIKE_TYPES: readonly PropertyType[] = ["date", "created_time", "last_edited_time"];

export const LOAD_LIMITS = [10, 25, 50, 100] as const;

// What toISOString writes: nearly every date in a database, and each one is checked on every edit.
const CANONICAL_TIME = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|1\d|2[0-8])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}Z$/;

export function isDatabaseDate(x: unknown): x is string {
  // Days 29 to 31 depend on the month, so those take the full check.
  if (typeof x === "string" && x.length === 24 && CANONICAL_TIME.test(x)) return true;
  if (typeof x !== "string" || !DAY_OR_TIME.test(x) || !Number.isFinite(Date.parse(x))) return false;
  return new Date(x.slice(0, 10)).toISOString().slice(0, 10) === x.slice(0, 10);
}

export function isSafeOpenTarget(target: unknown): target is string {
  if (typeof target !== "string" || /[\x00-\x1f\x7f]/.test(target)) return false;
  const trimmed = target.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  if (/^\/[\\/]/.test(trimmed) || trimmed.startsWith("\\")) return false;
  if (trimmed === "this" || trimmed === "created") return true;
  if (ID.test(trimmed)) return true;
  if (trimmed.startsWith("fs:")) {
    const rawPath = trimmed.slice(3);
    if (!rawPath || !/^[a-zA-Z0-9_-]+(?:\/.*)?$/.test(rawPath)) return false;
    const hasBadFsChars = (p: string) =>
      /[\u0000-\u001f\u007f\\]/.test(p)
      || /%2e|%2f|%5c/i.test(p)
      || /(?:^|[\\/])\.\.?(?:[\\/]|$)/.test(p);
    if (hasBadFsChars(rawPath)) return false;
    let decoded = rawPath;
    for (let i = 0; i < 4; i++) {
      let next: string;
      try {
        next = decodeURIComponent(decoded);
      } catch {
        // Fail closed on malformed percent-encoding instead of allowing undecoded payloads through.
        return false;
      }
      if (next === decoded) break;
      decoded = next;
      if (hasBadFsChars(decoded)) return false;
    }
    if (/%[0-9a-fA-F]{2}/.test(decoded)) return false;
    if (!/^[a-zA-Z0-9_-]+(?:\/.*)?$/.test(decoded)) return false;
    return true;
  }
  if (trimmed.startsWith("/")) return true;
  // Reject dangerous URI schemes even with hidden whitespace/case variations.
  const stripped = trimmed.replace(/\s+/g, "");
  if (/^(?:javascript|data|vbscript|file|blob):/i.test(stripped)) return false;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
      return false;
    }
  }
  return false;
}

export function fail(message: string): never { throw new EtudeError(message); }

export function record(x: unknown, what: string): Record<string, unknown> {
  if (!x || typeof x !== "object" || Array.isArray(x)) fail(`${what} must be an object`);
  return x as Record<string, unknown>;
}

export function list(x: unknown, what: string, limit = 5000): unknown[] {
  if (!Array.isArray(x)) fail(`${what} must be a list`);
  if (x.length > limit) throw new EtudeError(`at most ${limit} ${what}`, 413);
  return x;
}

export function string(x: unknown, what: string, limit = 100_000): string {
  if (typeof x !== "string" || x.includes("\0") || x.length > limit) fail(`${what} must be text up to ${limit} characters`);
  return x;
}

export function nameOf(x: unknown, what: string): string {
  return string(x, what, 256).trim() || fail(`${what} cannot be empty`);
}

function safeKey(x: unknown, what: string, limit = 256): string {
  const k = string(x, what, limit);
  if (!k || k === "__proto__" || k === "constructor" || k === "prototype" || Object.hasOwn(Object.prototype, k)) fail(`invalid ${what}`);
  return k;
}

export function idOf(x: unknown): string {
  if (typeof x !== "string" || !ID.test(x) || Object.hasOwn(Object.prototype, x) || x === "prototype") fail("invalid database identifier");
  return x;
}

export function actorOf(x: unknown, what = "person"): string {
  return string(x, what, 128).trim() || fail(`${what} cannot be empty`);
}

export function unique<T extends { id: string; name?: string }>(a: T[], what: string, names = true): T[] {
  const ids = new Set<string>(), seen = new Set<string>();
  for (const item of a) {
    const name = item.name?.toLowerCase();
    if (ids.has(item.id)) fail(`duplicate ${what} id "${item.id}"`);
    if (names && name && seen.has(name)) fail(`duplicate ${what} name "${item.name}"`);
    ids.add(item.id);
    if (name) seen.add(name);
  }
  return a;
}

export function oneOf<const T extends string>(x: unknown, values: readonly T[], what: string): T {
  const value = values.find((v) => v === x);
  if (value === undefined) fail(`${what} must be one of ${values.join(", ")}`);
  return value;
}

export const bool = (x: unknown): boolean => typeof x === "boolean" ? x : fail("expected true or false");

export const finite = (x: unknown): number => typeof x === "number" && Number.isFinite(x) ? x : fail("expected a finite number");

export const positive = (x: unknown) => finite(x) > 0 ? Number(x) : fail("expected a positive number");

export const nonNegativeInt = (x: unknown, max: number, what: string) =>
  typeof x === "number" && Number.isSafeInteger(x) && x >= 0 && x <= max ? x : fail(`${what} must be an integer between 0 and ${max}`);

export const positiveInt = (x: unknown, max: number, what: string) =>
  typeof x === "number" && Number.isSafeInteger(x) && x >= 1 && x <= max ? x : fail(`${what} must be an integer between 1 and ${max}`);

/** Far enough for "never", and still a date with a four-digit year. */
export const MAX_VERIFICATION_DAYS = 1_000_000;

const verificationDays = (x: unknown) => positive(x) <= MAX_VERIFICATION_DAYS ? Number(x) : fail(`verification days must be at most ${MAX_VERIFICATION_DAYS}`);

export const counter = (x: unknown) => Number.isSafeInteger(x) && positive(x) < Number.MAX_SAFE_INTEGER ? Number(x) : fail("invalid database counter");

export const colorOf = (x: unknown) => typeof x === "string" && COLOR.test(x) ? x : fail("expected a color name or hex color");

const dateTime = (s: string) => Date.parse(s.includes("T") && !/(?:Z|[+-]\d\d:\d\d)$/.test(s) ? s + "Z" : s);

export function coverOf(x: unknown): string | null {
  if (!x) return null;
  const s = string(x, "cover", 500);
  if (/[\u0000-\u001f\u007f]/.test(s) || /^\/[\\/]/.test(s.trim())) fail("unsafe cover value");
  if (MEDIA.test(s) || COLOR.test(s) || /^(?:linear|radial)-gradient\([a-zA-Z0-9#.,%() /-]+\)$/.test(s) && !/url\s*\(/i.test(s)) return s;
  return fail("expected a cover color, gradient or collection media file");
}

function avatarOf(x: unknown): string {
  const raw = string(x, "avatar", 500);
  if (/[\x00-\x1f\x7f]/.test(raw)) fail("unsafe avatar value");
  const s = raw.trim();
  if (!s) fail("avatar cannot be empty");
  if (/^\/[\\/]/.test(s) || s.startsWith("\\")) fail("unsafe avatar value");
  if (/^(?:javascript|data|vbscript|file|blob):/i.test(s.replace(/\s+/g, ""))) fail("unsafe avatar value");
  if (MEDIA.test(s)) return s;
  if (/^https?:\/\//i.test(s)) {
    try {
      const parsed = new URL(s);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") return s;
    } catch {
      fail("invalid avatar URL");
    }
    fail("invalid avatar URL");
  }
  if (/^files\//i.test(s) || /[\\/]/.test(s)) fail("invalid avatar media file");
  if (s.length <= 120) return s;
  return fail("expected a media file, HTTP(S) URL, or short avatar label");
}

export function dateOf(raw: unknown): DatabaseDate {
  const obj = typeof raw === "string" ? { start: raw } : record(raw, "date");
  const { start, end, includeTime, timeZone, remind } = obj;
  if (!isDatabaseDate(start) || (end != null && end !== "" && !isDatabaseDate(end))) fail("dates must be valid YYYY-MM-DD or ISO datetimes");
  const out: DatabaseDate = { start };
  if (end) {
    // A floating datetime has the same ordering on every device, including during a DST transition.
    if (dateTime(end) < dateTime(start)) fail("date range ends before it starts");
    out.end = end;
  }
  if (includeTime !== undefined) out.includeTime = bool(includeTime);
  if (timeZone !== undefined && timeZone !== null && timeZone !== "") out.timeZone = string(timeZone, "time zone", 100).trim() || fail("time zone cannot be empty");
  if (remind !== undefined) out.remind = oneOf(remind, DATE_REMINDS, "date reminder");
  return out;
}

export function verificationOf(raw: unknown): DatabaseVerification {
  const v = record(raw, "verification");
  const out: DatabaseVerification = { state: oneOf(v.state, ["verified", "unverified"], "verification state") };
  if (v.verifiedBy !== undefined && v.verifiedBy !== null && v.verifiedBy !== "") out.verifiedBy = actorOf(v.verifiedBy, "verifiedBy");
  if (v.start !== undefined && v.start !== null && v.start !== "") {
    if (!isDatabaseDate(v.start)) fail("verification start must be a valid date");
    out.start = v.start;
  }
  if (v.end !== undefined) {
    if (v.end === null || v.end === "") out.end = null;
    else {
      if (!isDatabaseDate(v.end)) fail("verification end must be a valid date");
      if (out.start && dateTime(v.end) < dateTime(out.start)) fail("verification ends before it starts");
      out.end = v.end;
    }
  }
  return out;
}

function actionPropValueOf(raw: unknown): ActionPropValue {
  if (raw === null || typeof raw === "boolean") return raw;
  if (typeof raw === "number") return finite(raw);
  if (typeof raw === "string") return string(raw, "action property value");
  if (Array.isArray(raw)) return list(raw, "action property values").map((x) => string(x, "action property value", 1000));
  const obj = record(raw, "action property value");
  if ("state" in obj) return verificationOf(obj);
  return dateOf(obj);
}

function actionPropsOf(raw: unknown): Record<string, ActionPropValue> {
  const obj = record(raw, "action properties");
  const entries = Object.entries(obj);
  if (entries.length > 256) throw new EtudeError("at most 256 action properties", 413);
  const out: Record<string, ActionPropValue> = {};
  for (const [k, v] of entries) {
    const key = safeKey(k, "action property", 256);
    out[key] = actionPropValueOf(v);
  }
  return out;
}

export function actionStepOf(raw: unknown): DatabaseActionStep {
  const s = record(raw, "action step");
  const type = oneOf(s.type, ["edit_row", "add_row", "verify_row", "archive_row", "confirm", "open_page", "notify"], "action type");
  switch (type) {
    case "edit_row": {
      const out: Extract<DatabaseActionStep, { type: "edit_row" }> = { type, props: actionPropsOf(s.props) };
      if (s.mode !== undefined) out.mode = oneOf(s.mode, ["set", "add", "remove"], "edit_row mode");
      return out;
    }
    case "add_row": {
      const out: Extract<DatabaseActionStep, { type: "add_row" }> = { type };
      if (s.databaseId !== undefined && s.databaseId !== null && s.databaseId !== "") out.databaseId = string(s.databaseId, "target database", 4096);
      if (s.templateId !== undefined) out.templateId = s.templateId === null ? null : idOf(s.templateId);
      if (s.props !== undefined) out.props = actionPropsOf(s.props);
      return out;
    }
    case "verify_row": {
      const out: Extract<DatabaseActionStep, { type: "verify_row" }> = {
        type,
        state: oneOf(s.state, ["verified", "unverified"], "verification state"),
      };
      if (s.days !== undefined) out.days = s.days === null ? null : verificationDays(s.days);
      return out;
    }
    case "archive_row":
      return { type };
    case "confirm": {
      const out: Extract<DatabaseActionStep, { type: "confirm" }> = { type, title: nameOf(s.title, "confirmation title") };
      if (s.body !== undefined) out.body = string(s.body, "confirmation body", 2000);
      if (s.confirmLabel !== undefined) out.confirmLabel = string(s.confirmLabel, "confirm label", 128);
      if (s.cancelLabel !== undefined) out.cancelLabel = string(s.cancelLabel, "cancel label", 128);
      return out;
    }
    case "open_page": {
      if (!isSafeOpenTarget(s.target)) fail("unsafe or invalid open_page target");
      return { type, target: s.target.trim() };
    }
    case "notify":
      return { type, message: string(s.message, "notification message", 1000) };
  }
}

export function personOf(raw: unknown): DatabasePerson {
  const p = record(raw, "person");
  const out: DatabasePerson = { id: idOf(p.id), name: nameOf(p.name, "person name") };
  if (p.email !== undefined && p.email !== null && p.email !== "") out.email = string(p.email, "person email", 256).trim();
  if (p.color !== undefined && p.color !== null && p.color !== "") out.color = colorOf(p.color);
  if (p.avatar !== undefined && p.avatar !== null && p.avatar !== "") out.avatar = avatarOf(p.avatar);
  return out;
}

export function propertyOf(raw: unknown): DatabaseProperty {
  const p = record(raw, "database property");
  const out: DatabaseProperty = { id: idOf(p.id), name: nameOf(p.name, "property name"), type: oneOf(p.type, PROPERTY_TYPES, "property type") };
  if (p.wrap !== undefined) out.wrap = bool(p.wrap);
  switch (out.type) {
    case "status":
    case "select":
    case "multi_select": {
      const options = p.options === undefined ? (out.type === "status" ? statuses() : []) : list(p.options, "options");
      out.options = unique(options.map((rawOption) => {
        const o = record(rawOption, "option");
        return option(idOf(o.id), nameOf(o.name, "option name"), colorOf(o.color ?? "grey"),
          out.type === "status" ? oneOf(o.group ?? "todo", ["todo", "in_progress", "complete"], "status group") : undefined);
      }), "option");
      if (out.type === "status" && p.statusShowAs !== undefined) out.statusShowAs = oneOf(p.statusShowAs, ["status", "checkbox"], "status display");
      if ((out.type === "status" || out.type === "select") && p.defaultOptionId !== undefined && p.defaultOptionId !== null && p.defaultOptionId !== "") {
        const defaultId = idOf(p.defaultOptionId);
        if (!out.options.some((o) => o.id === defaultId)) fail(`unknown default option "${defaultId}" for ${out.name}`);
        out.defaultOptionId = defaultId;
      }
      break;
    }
    case "number":
      if (p.format !== undefined) out.format = oneOf(p.format, ["number", "integer", "percent", "currency"], "number format");
      if (p.currency !== undefined) out.currency = oneOf(p.currency, CURRENCIES, "currency");
      if (p.display !== undefined) out.display = oneOf(p.display, ["number", "bar", "ring"], "display");
      if (p.max !== undefined) out.max = positive(p.max);
      if (p.numberMin !== undefined && p.numberMin !== null) out.numberMin = finite(p.numberMin);
      if (p.numberMax !== undefined && p.numberMax !== null) out.numberMax = finite(p.numberMax);
      if (out.numberMin !== undefined && out.numberMax !== undefined && out.numberMin > out.numberMax) fail("numberMin cannot exceed numberMax");
      if (p.color !== undefined) out.color = colorOf(p.color);
      if (p.showNumber !== undefined) out.showNumber = bool(p.showNumber);
      break;
    case "date":
    case "created_time":
    case "last_edited_time":
      if (p.dateFormat !== undefined) out.dateFormat = oneOf(p.dateFormat, DATE_FORMATS, "date format");
      if (p.timeFormat !== undefined) out.timeFormat = oneOf(p.timeFormat, TIME_FORMATS, "time format");
      if (p.timeZone !== undefined && p.timeZone !== null && p.timeZone !== "") out.timeZone = string(p.timeZone, "time zone", 100).trim() || fail("time zone cannot be empty");
      if (out.type === "date" && p.showInAgenda !== undefined) out.showInAgenda = bool(p.showInAgenda);
      break;
    case "relation":
      if (p.databaseId) out.databaseId = string(p.databaseId, "relation target", 4096);
      if (p.inverseId) out.inverseId = idOf(p.inverseId);
      if (p.inverseName) out.inverseName = nameOf(p.inverseName, "inverse name");
      if (p.limit !== undefined && p.limit !== null) out.limit = p.limit === 1 ? 1 : fail("relation limit must be 1");
      if (p.showProperties !== undefined) out.showProperties = [...new Set(list(p.showProperties, "shown relation properties", 64).map(idOf))];
      break;
    case "rollup":
      if (p.relationId) out.relationId = idOf(p.relationId);
      if (p.targetId) out.targetId = idOf(p.targetId);
      if (p.aggregation !== undefined) out.aggregation = oneOf(p.aggregation, AGGREGATIONS, "rollup calculation");
      if (p.format !== undefined) out.format = oneOf(p.format, ["number", "integer", "percent", "currency"], "number format");
      if (p.currency !== undefined) out.currency = oneOf(p.currency, CURRENCIES, "currency");
      if (p.display !== undefined) out.display = oneOf(p.display, ["number", "bar", "ring"], "display");
      if (p.max !== undefined) out.max = positive(p.max);
      if (p.color !== undefined) out.color = colorOf(p.color);
      if (p.showNumber !== undefined) out.showNumber = bool(p.showNumber);
      break;
    case "formula":
      if (p.formula !== undefined) out.formula = string(p.formula, "formula", 16_384);
      if (p.format !== undefined) out.format = oneOf(p.format, ["number", "integer", "percent", "currency"], "number format");
      if (p.currency !== undefined) out.currency = oneOf(p.currency, CURRENCIES, "currency");
      if (p.display !== undefined) out.display = oneOf(p.display, ["number", "bar", "ring"], "display");
      if (p.max !== undefined) out.max = positive(p.max);
      if (p.color !== undefined) out.color = colorOf(p.color);
      if (p.showNumber !== undefined) out.showNumber = bool(p.showNumber);
      break;
    case "unique_id":
      if (p.prefix !== undefined) out.prefix = string(p.prefix, "ID prefix", 64);
      break;
    case "person":
      if (p.limit !== undefined && p.limit !== null) out.limit = p.limit === 1 ? 1 : fail("person limit must be 1");
      if (p.defaultPerson !== undefined && p.defaultPerson !== null && p.defaultPerson !== "") out.defaultPerson = actorOf(p.defaultPerson, "default person");
      break;
    case "button":
      if (p.buttonLabel !== undefined) out.buttonLabel = string(p.buttonLabel, "button label", 128);
      if (p.buttonIcon !== undefined && p.buttonIcon !== null) out.buttonIcon = string(p.buttonIcon, "button icon", 120);
      if (p.buttonColor !== undefined) out.buttonColor = colorOf(p.buttonColor);
      if (p.actions !== undefined) out.actions = list(p.actions, "button actions", 32).map(actionStepOf);
      break;
    case "verification":
      if (p.verificationDefaultDays !== undefined) out.verificationDefaultDays = p.verificationDefaultDays === null ? null : verificationDays(p.verificationDefaultDays);
      if (p.ownerPropertyId !== undefined && p.ownerPropertyId !== null && p.ownerPropertyId !== "") out.ownerPropertyId = idOf(p.ownerPropertyId);
      break;
  }
  return out;
}

export function optionMap(p: DatabaseProperty) {
  const ids = new Set(p.options?.map((o) => o.id));
  const byName = new Map(p.options?.map((o) => [o.name.toLowerCase(), o.id]));
  return (value: unknown) => {
    const v = string(value, "option");
    return ids.has(v) ? v : byName.get(v.toLowerCase()) ?? fail(`unknown option "${v.slice(0, 100)}" for ${p.name}`);
  };
}

export function cellOf(p: DatabaseProperty, value: unknown, optionId: (value: unknown) => string): CellValue {
  if (isComputed(p.type)) fail(`${p.name} is a computed property`);
  if (value == null) return p.type === "title" ? "" : null;
  switch (p.type) {
    case "number": {
      const n = finite(value);
      if (p.numberMin !== undefined && n < p.numberMin) fail(`${p.name} must be at least ${p.numberMin}`);
      if (p.numberMax !== undefined && n > p.numberMax) fail(`${p.name} must be at most ${p.numberMax}`);
      return n;
    }
    case "checkbox": return bool(value);
    case "date": return dateOf(value);
    case "verification": return verificationOf(value);
    case "select": case "status": return optionId(value);
    case "person": {
      const ids = [...new Set(list(value, p.name, 256).map((x) => actorOf(x, p.name)))];
      return p.limit === 1 && ids.length > 1 ? ids.slice(0, 1) : ids;
    }
    case "files": case "relation": case "multi_select": {
      const ids = list(value, p.name).map((x) => {
        if (p.type === "multi_select") return optionId(x);
        if (p.type === "relation") return idOf(x);
        return typeof x === "string" && MEDIA.test(x) ? x : fail("a file must reference collection media (files/<sha256>.<ext>)");
      });
      const deduped = [...new Set(ids)];
      return p.type === "relation" && p.limit === 1 && deduped.length > 1 ? deduped.slice(0, 1) : deduped;
    }
    default: return string(value, p.name);
  }
}

export function strings(raw: unknown, what: string, limit = 5000): string[] {
  return [...new Set(list(raw, what, limit).map((id) => string(id, what)))];
}

export function isNonEmptyCellValue(value: CellValue | undefined): value is CellValue {
  if (value === undefined || value === null || value === "") return false;
  if (Array.isArray(value) && value.length === 0) return false;
  return true;
}

// ---------------------------------------------------------------- Shared Structural Helpers

export function parseIsoMs(iso: string): number {
  return Date.parse(iso.includes("T") && !/(?:Z|[+-]\d\d:\d\d)$/.test(iso) ? iso + "Z" : iso);
}
