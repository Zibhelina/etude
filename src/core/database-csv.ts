import {
  addProperty, addRows, databaseId, editProperty, isComputed, isDatabaseDate, rowTitle,
  type CellValue, type DatabaseCurrency, type DatabaseDate, type DatabaseDoc, type DatabaseOption,
  type DatabasePerson, type DatabaseProperty, type DatabaseRow, type DatabaseVerification, type PropertyType,
} from "./database.ts";
import { formatValue, queryDatabase } from "./database-query.ts";
import { verificationStatus } from "./database-structure.ts";
import { EtudeError } from "./errors.ts";
import type { DocNode } from "./notes-md.ts";

/** RFC 4180, accepting LF or CR files too. Line endings inside a quoted field are data. */
export function parseCsv(text: string): string[][] {
  if (typeof text !== "string") throw new EtudeError("give the CSV as text");
  if (text.length > 16 * 1024 * 1024) throw new EtudeError("CSV exceeds 16 MB", 413);
  const records: string[][] = [];
  let i = text.startsWith("\uFEFF") ? 1 : 0;
  while (i < text.length) {
    const row: string[] = [];
    for (;;) {
      const error = (detail: string) => new EtudeError(`CSV record ${records.length + 1}, column ${row.length + 1}: ${detail}`);
      let value = "";
      if (text[i] === '"') {
        let start = ++i;
        for (;;) {
          i = text.indexOf('"', i);
          if (i < 0) throw error("missing closing quote");
          value += text.slice(start, i++);
          if (text[i] !== '"') break;
          value += '"';
          start = ++i;
        }
        if (i < text.length && !/[,\r\n]/.test(text[i])) throw error("unexpected text after closing quote");
      } else {
        const start = i;
        while (i < text.length && !/[,\r\n]/.test(text[i])) {
          if (text[i] === '"') throw error("quote in an unquoted field");
          i++;
        }
        value = text.slice(start, i);
      }
      row.push(value);
      if (row.length > 512) throw error("at most 512 columns");
      if (text[i] !== ",") break;
      i++;
    }
    if (text[i] === "\r") i++;
    if (text[i] === "\n") i++;
    records.push(row);
    if (records.length > 50_001) throw new EtudeError("CSV exceeds 50,000 rows", 413);
  }
  return records;
}
function csvField(value: string): string {
  return /[,"\r\n]/.test(value) || value.startsWith("\uFEFF") ? '"' + value.replaceAll('"', '""') + '"' : value;
}
export function serializeCsv(rows: readonly (readonly string[])[]): string {
  return rows.length ? rows.map((row) => row.map(csvField).join(",")).join("\r\n") + "\r\n" : "";
}

const NUMERIC = /^[+-]?(?:(?:0|[1-9]\d*)(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const AMOUNT_DIGITS = /^[+-]?(?:(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const CHECKBOX = /^(?:true|false|yes|no)$/i;
const MEDIA_REF = /^files\/[0-9a-f]{64}\.[a-zA-Z0-9]{1,10}$/;
const MONTHS = "january february march april may june july august september october november december".split(" ");
const pad2 = (n: number) => String(n).padStart(2, "0");
const dateStamp = (s: string) => Date.parse(s.includes("T") && !/(?:Z|[+-]\d\d:\d\d)$/.test(s) ? s + "Z" : s);

const CURRENCY_TOKENS = new Map<string, DatabaseCurrency>([
  ["$", "USD"], ["US$", "USD"], ["USD", "USD"],
  ["€", "EUR"], ["EUR", "EUR"],
  ["R$", "BRL"], ["BRL", "BRL"],
  ["CA$", "CAD"], ["C$", "CAD"], ["CAD", "CAD"],
  ["£", "GBP"], ["GBP", "GBP"],
  ["¥", "JPY"], ["JP¥", "JPY"], ["JPY", "JPY"],
  ["CN¥", "CNY"], ["CNY", "CNY"], ["RMB", "CNY"],
  ["₩", "KRW"], ["KRW", "KRW"],
  ["₹", "INR"], ["INR", "INR"],
  ["A$", "AUD"], ["AU$", "AUD"], ["AUD", "AUD"],
  ["CHF", "CHF"], ["FR.", "CHF"],
  ["MX$", "MXN"], ["MXN", "MXN"],
  ["AR$", "ARS"], ["ARS", "ARS"],
  ["SEK", "SEK"], ["NOK", "NOK"], ["DKK", "DKK"],
  ["ZŁ", "PLN"], ["PLN", "PLN"],
  ["₺", "TRY"], ["TRY", "TRY"],
  ["NZ$", "NZD"], ["NZD", "NZD"],
  ["S$", "SGD"], ["SG$", "SGD"], ["SGD", "SGD"],
  ["HK$", "HKD"], ["HKD", "HKD"],
]);

const CURRENCY_PREFIX = /^([+-]?)\s*(US\$|CA\$|AU\$|NZ\$|SG\$|HK\$|MX\$|AR\$|JP¥|CN¥|R\$|C\$|A\$|S\$|\$|€|£|¥|₩|₹|₺|zł|Fr\.|kr\.?(?=\s|\d)|(?:USD|EUR|BRL|CAD|GBP|JPY|CNY|RMB|KRW|INR|AUD|CHF|MXN|ARS|SEK|NOK|DKK|PLN|TRY|NZD|SGD|HKD)(?=\s))\s*([+-]?)/i;
const CURRENCY_SUFFIX = /\s*(€|£|¥|₩|₹|₺|zł|kr\.?|CHF|USD|EUR|BRL|CAD|GBP|JPY|CNY|RMB|KRW|INR|AUD|MXN|ARS|SEK|NOK|DKK|PLN|TRY|NZD|SGD|HKD)$/i;

function resolveCurrencyToken(rawToken: string, headerName?: string): DatabaseCurrency | undefined {
  const upper = rawToken.toUpperCase();
  if (upper === "KR" || upper === "KR.") {
    if (headerName && /\b(?:nok|norway|norwegian)\b/i.test(headerName)) return "NOK";
    if (headerName && /\b(?:dkk|denmark|danish)\b/i.test(headerName)) return "DKK";
    return "SEK";
  }
  return CURRENCY_TOKENS.get(upper);
}

export interface ParsedAmount {
  n: number;
  unit?: "%" | DatabaseCurrency;
}

/** Parse plain numbers, percentages, and all 21 supported currencies while keeping padded IDs and unsafe ints as text. */
export function parseAmount(value: string, headerName?: string): ParsedAmount | undefined {
  const trimmed = value.trim();
  if (!trimmed) return;
  const percent = trimmed.endsWith("%");
  const prefix = CURRENCY_PREFIX.exec(trimmed);
  if (prefix && percent) return;
  let unit: "%" | DatabaseCurrency | undefined;
  let digits = trimmed;
  if (prefix) {
    if (prefix[1] && prefix[3]) return;
    unit = resolveCurrencyToken(prefix[2], headerName);
    if (!unit) return;
    digits = (prefix[1] || prefix[3]) + trimmed.slice(prefix[0].length).trimStart();
  } else if (percent) {
    unit = "%";
    digits = trimmed.slice(0, -1).trimEnd();
  } else {
    const suffix = CURRENCY_SUFFIX.exec(trimmed);
    if (suffix) {
      unit = resolveCurrencyToken(suffix[1], headerName);
      if (!unit) return;
      digits = trimmed.slice(0, suffix.index).trimEnd();
    }
  }
  if (!AMOUNT_DIGITS.test(digits)) return;
  const n = Number(digits.replaceAll(",", ""));
  if (!Number.isFinite(n) || (Number.isInteger(n) && !Number.isSafeInteger(n))) return;
  return { n, ...(unit && { unit }) };
}

/** Deterministic calendar date parser (ISO, YYYY/MM/DD, and English month names without host-locale Date.parse). */
export function parseDatePart(value: string, fallbackDay?: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return;
  if (trimmed.includes("T") && isDatabaseDate(trimmed)) return trimmed;
  const named = /^([a-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})\b/i.exec(trimmed);
  const numeric = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/.exec(trimmed);
  let day = fallbackDay;
  if (named) {
    const name = named[1].toLowerCase();
    const month = MONTHS.findIndex((m) => m === name || m.slice(0, 3) === name);
    if (month < 0) return;
    day = named[3] + "-" + pad2(month + 1) + "-" + pad2(+named[2]);
  } else if (numeric) {
    day = numeric[1] + "-" + pad2(+numeric[2]) + "-" + pad2(+numeric[3]);
  }
  if (!day || !isDatabaseDate(day)) return;
  const rest = trimmed.slice((named ?? numeric)?.[0].length ?? 0).trim();
  if (!rest) return day;
  const clock = /^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?\s*(am|pm)?$/i.exec(rest);
  if (!clock) return;
  let hour = Number(clock[1]);
  if (clock[4]) {
    if (hour < 1 || hour > 12) return;
    hour = hour % 12 + (clock[4].toLowerCase() === "pm" ? 12 : 0);
  }
  if (hour > 23) return;
  return day + "T" + pad2(hour) + ":" + clock[2] + (clock[3] ? ":" + clock[3] : "");
}

export function parseDateValue(value: string): DatabaseDate | undefined {
  const trimmed = value.trim();
  if (!trimmed) return;
  if (trimmed.startsWith("{")) {
    try {
      const date = JSON.parse(trimmed);
      if (isDatabaseDate(date?.start) && (date.end === undefined || isDatabaseDate(date.end))) {
        if (date.end && dateStamp(date.end) < dateStamp(date.start)) return;
        return date;
      }
    } catch {
      return;
    }
  }
  const parts = trimmed.split("→", 3).map((v) => v.trim().replace(/^@/, ""));
  if (parts.length > 2) return;
  const start = parseDatePart(parts[0]);
  if (!start) return;
  const out: DatabaseDate = { start };
  if (parts.length === 2) {
    const end = parts[1] && parseDatePart(parts[1], start.slice(0, 10));
    if (!end || dateStamp(end) < dateStamp(start)) return;
    out.end = end;
  }
  if (start.includes("T") || out.end?.includes("T")) out.includeTime = true;
  return out;
}

export function inferStatusGroup(label: string): NonNullable<DatabaseOption["group"]> {
  if (/^(?:done|completed?|finished|closed|shipped|published|resolved|cancelled|canceled)$/i.test(label)) return "complete";
  if (/^(?:in[ -]?progress|doing|started|in review|review|blocked|ongoing|active|working on it)$/i.test(label)) return "in_progress";
  return "todo";
}

function isPhoneValue(v: string, phoneHeader: boolean): boolean {
  if (!phoneHeader && !/^\+|[ ()]|^\d{3}-\d{3,4}-\d{4}$/.test(v)) return false;
  return /^\+?[\d.() -]+$/.test(v) && /^\d{7,15}$/.test(v.replace(/\D/g, ""));
}

function isJsonStringArray(v: string): string[] | undefined {
  if (!v.startsWith("[") || !v.endsWith("]")) return;
  try {
    const parsed: unknown = JSON.parse(v);
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === "string")) return parsed;
  } catch {
    return;
  }
  return;
}

const STATUS_HEADER = /^(?:status|state)$/i;
const SELECT_HEADER = /^(?:priority|category|stage|type|kind|severity|tier|level|department|group|phase)$/i;
const MULTI_HEADER = /^(?:tags|labels|topics|keywords|skills|multi[ _-]?select)$/i;
const PERSON_HEADER = /^(?:assignee|owner|person|people|author|writer|reviewer|lead|responsible|assigned to)$/i;
const PHONE_HEADER = /\b(?:phone|mobile|tel|telephone)\b/i;
const VERIFICATION_HEADER = /^verification$/i;
const VERIFICATION_VALUE = /^(?:verified(?:\s+until\s+.+)?|unverified|expired(?:\s+(?:on\s+)?.+)?)$/i;

interface ColumnInference {
  type: PropertyType;
  numberFormat?: "percent" | "currency";
  currency?: DatabaseCurrency;
  mixedUnits?: boolean;
  hadEmptyArrayLiteral?: boolean;
}

function analyzeColumn(values: string[], headerName?: string): ColumnInference {
  const nonempty = values.filter((v) => v !== "");
  if (!nonempty.length) return { type: "text" };
  const hadEmptyArrayLiteral = nonempty.some((x) => x.trim() === "[]");
  const phoneHeader = !!(headerName && PHONE_HEADER.test(headerName));

  // Header-explicit phone before plain numbers so 10-digit unformatted phone columns infer as phone.
  if (phoneHeader && nonempty.every((x) => isPhoneValue(x.trim(), true))) return { type: "phone", hadEmptyArrayLiteral };

  // Numbers, percents, and currencies (rejecting mixed units).
  const amounts = nonempty.map((x) => parseAmount(x, headerName));
  if (amounts.every((a): a is ParsedAmount => a !== undefined)) {
    const units = new Set(amounts.flatMap((a) => a.unit ? [a.unit] : []));
    if (units.size > 1) return { type: "text", mixedUnits: true, hadEmptyArrayLiteral };
    const [unit] = units;
    if (unit === "%") return { type: "number", numberFormat: "percent", hadEmptyArrayLiteral };
    if (unit) return { type: "number", numberFormat: "currency", currency: unit, hadEmptyArrayLiteral };
    if (nonempty.every((x) => NUMERIC.test(x) && Number.isFinite(Number(x)) && (!Number.isInteger(Number(x)) || Number.isSafeInteger(Number(x))))) {
      return { type: "number", hadEmptyArrayLiteral };
    }
  }

  if (nonempty.every((x) => CHECKBOX.test(x.trim()))) return { type: "checkbox", hadEmptyArrayLiteral };
  if (nonempty.every((x) => !!parseDateValue(x))) return { type: "date", hadEmptyArrayLiteral };
  if (nonempty.every((x) => /^https?:\/\/[^\s]+$/i.test(x.trim()))) return { type: "url", hadEmptyArrayLiteral };
  if (nonempty.every((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x.trim()))) return { type: "email", hadEmptyArrayLiteral };
  if (nonempty.every((x) => isPhoneValue(x.trim(), false))) return { type: "phone", hadEmptyArrayLiteral };

  // JSON array strings: e.g. '["A","B"]' -> multi_select (or files if all entries are media refs); never all-"[]".
  const arrays = nonempty.map((x) => isJsonStringArray(x.trim()));
  if (arrays.every((arr): arr is string[] => arr !== undefined)) {
    const flat = arrays.flat();
    if (flat.length > 0) {
      if (flat.every((item) => MEDIA_REF.test(item))) return { type: "files", hadEmptyArrayLiteral };
      if (flat.every((item) => item.trim().length > 0 && item.length <= 48 && !/[\r\n]/.test(item))) {
        return { type: "multi_select", hadEmptyArrayLiteral };
      }
    }
    return { type: "text", hadEmptyArrayLiteral };
  }

  // Header-aware hints work even on 1-2 row tables, while protecting free-text notes and rejecting "[]".
  const shortClean = !hadEmptyArrayLiteral && nonempty.every((x) => x.length <= 48 && x.trim() === x && !/[\r\n]/.test(x));
  if (headerName) {
    const h = headerName.trim();
    if (VERIFICATION_HEADER.test(h) && nonempty.every((x) => VERIFICATION_VALUE.test(x.trim()))) {
      return { type: "verification", hadEmptyArrayLiteral };
    }
    if (PERSON_HEADER.test(h) && !hadEmptyArrayLiteral && nonempty.every((x) => x.length <= 128 && !/[\r\n]/.test(x))) {
      return { type: "person", hadEmptyArrayLiteral };
    }
    if (STATUS_HEADER.test(h) && shortClean) return { type: "status", hadEmptyArrayLiteral };
    if (SELECT_HEADER.test(h) && shortClean) return { type: "select", hadEmptyArrayLiteral };
    if (MULTI_HEADER.test(h) && !hadEmptyArrayLiteral && nonempty.every((x) => !/[\r\n]/.test(x) && x.split(",").every((t) => t.trim().length > 0 && t.trim().length <= 48))) {
      return { type: "multi_select", hadEmptyArrayLiteral };
    }
  }

  // Statistical select inference requires >= 3 rows with repeating short labels and never accepts "[]".
  const distinct = new Set(nonempty);
  if (!hadEmptyArrayLiteral && nonempty.length >= 3 && distinct.size <= Math.min(20, Math.ceil(nonempty.length / 2)) && shortClean) {
    return { type: "select", hadEmptyArrayLiteral };
  }
  return { type: "text", hadEmptyArrayLiteral };
}

export function inferColumn(values: string[], headerName?: string): PropertyType {
  return analyzeColumn(values, headerName).type;
}

function plan(db: DatabaseDoc, text: string) {
  const [head, ...rows] = parseCsv(text);
  if (!head) throw new EtudeError("CSV needs a header row");
  const headers = head.map((name, i) => name.trim() || `Column ${i + 1}`);
  const lower = headers.map((name) => name.toLowerCase());
  if (new Set(lower).size !== headers.length) throw new EtudeError("CSV column names must be unique");
  for (const [i, fields] of rows.entries()) {
    if (fields.length !== headers.length) throw new EtudeError(`CSV record ${i + 2} has ${fields.length} fields, expected ${headers.length}`);
  }
  const existing = lower.map((name) => db.properties.find((p) => p.name.toLowerCase() === name));
  const analyses = headers.map((header, i) => analyzeColumn(rows.map((r) => r[i]), header));
  const types = existing.map((p, i) => p?.type ?? analyses[i].type);
  if (!existing.some((p) => p?.type === "title")) {
    const unmatched = existing.flatMap((p, i) => p ? [] : [i]);
    const title = unmatched.find((i) => /^(name|title|task|project|item)$/.test(lower[i])) ??
      unmatched.find((i) => types[i] === "text") ?? unmatched[0];
    if (title !== undefined) {
      existing[title] = db.properties.find((p) => p.type === "title");
      types[title] = "title";
    }
  }
  const warnings: string[] = [];
  for (let i = 0; i < headers.length; i++) {
    const existingProp = existing[i];
    if (existingProp && isComputed(existingProp.type)) {
      warnings.push(`Column "${headers[i]}" maps to computed property "${existingProp.name}" and its values will be skipped.`);
    }
    if (analyses[i].mixedUnits) {
      warnings.push(`Column "${headers[i]}" contains mixed units and was kept as text.`);
    }
    if (analyses[i].hadEmptyArrayLiteral) {
      warnings.push(`Column "${headers[i]}" contains empty list markers ("[]") which will not be imported as select options.`);
    }
    if (existingProp && (existingProp.type === "relation" || existingProp.type === "files")) {
      warnings.push(`Column "${headers[i]}" imports raw ${existingProp.type} identifiers only; use JSON for full-fidelity transfer.`);
    }
  }
  if (rows.length > 0 && rows.length <= 2 && existing.some((p) => !p)) {
    warnings.push("Small CSV sample (1–2 rows): review inferred column types before importing.");
  }
  return { headers, rows, types, existing, analyses, warnings };
}

export interface CsvPreview {
  headers: string[];
  rows: string[][];
  types: PropertyType[];
  warnings: string[];
  schemaLossNote: boolean;
}

export function previewCsv(db: DatabaseDoc, text: string): CsvPreview {
  const { headers, rows, types, warnings } = plan(db, text);
  return { headers, rows, types, warnings, schemaLossNote: true };
}

function listValue(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (!trimmed.startsWith("[")) return trimmed.split(",").map((s) => s.trim()).filter(Boolean);
  try {
    const value: unknown = JSON.parse(trimmed);
    if (Array.isArray(value) && value.every((s) => typeof s === "string")) return value;
  } catch {
    throw new EtudeError("expected a list of strings");
  }
  throw new EtudeError("expected a list of strings");
}

function parseVerificationText(text: string, nowIso: string): DatabaseVerification {
  const trimmed = text.trim();
  if (!trimmed) return { state: "unverified" };
  if (trimmed.startsWith("{")) {
    try {
      const obj = JSON.parse(trimmed);
      if (obj && typeof obj === "object" && (obj.state === "verified" || obj.state === "unverified")) {
        const out: DatabaseVerification = { state: obj.state };
        if (typeof obj.verifiedBy === "string" && obj.verifiedBy.trim()) out.verifiedBy = obj.verifiedBy.trim();
        if (typeof obj.start === "string" && isDatabaseDate(obj.start)) out.start = obj.start;
        if (obj.end === null) out.end = null;
        else if (typeof obj.end === "string" && isDatabaseDate(obj.end)) out.end = obj.end;
        return out;
      }
    } catch {
      throw new EtudeError("expected verified or unverified");
    }
    throw new EtudeError("expected verified or unverified");
  }
  const untilIso = /^verified\s+until\s+(\d{4}-\d{2}-\d{2})$/i.exec(trimmed);
  if (untilIso) {
    if (!isDatabaseDate(untilIso[1])) throw new EtudeError("expected a valid verification expiration date");
    const end = `${untilIso[1]}T23:59:59.999Z`;
    const start = Date.parse(end) < Date.parse(nowIso) ? end : nowIso;
    return { state: "verified", start, end };
  }
  const untilAny = /^verified\s+until\s+(.+)$/i.exec(trimmed);
  if (untilAny) {
    const parsed = parseDatePart(untilAny[1]);
    if (!parsed) throw new EtudeError("expected a valid verification expiration date");
    const end = /^\d{4}-\d{2}-\d{2}$/.test(parsed) ? `${parsed}T23:59:59.999Z` : parsed;
    const start = dateStamp(end) < dateStamp(nowIso) ? end : nowIso;
    return { state: "verified", start, end };
  }
  if (/^(?:verified|true)$/i.test(trimmed)) return { state: "verified", start: nowIso, end: null };
  const expiredIso = /^expired(?:\s+(?:on\s+)?(\d{4}-\d{2}-\d{2}))?$/i.exec(trimmed);
  if (expiredIso) {
    if (expiredIso[1]) {
      if (!isDatabaseDate(expiredIso[1])) throw new EtudeError("expected a valid verification expiration date");
      return { state: "verified", start: `${expiredIso[1]}T00:00:00.000Z`, end: `${expiredIso[1]}T23:59:59.999Z` };
    }
    const yesterdayIso = new Date(Date.parse(nowIso) - 86_400_000).toISOString();
    return { state: "verified", start: yesterdayIso, end: yesterdayIso };
  }
  const expiredAny = /^expired\s+(?:on\s+)?(.+)$/i.exec(trimmed);
  if (expiredAny) {
    const parsed = parseDatePart(expiredAny[1]);
    if (!parsed) throw new EtudeError("expected a valid verification expiration date");
    const day = parsed.slice(0, 10);
    return { state: "verified", start: `${day}T00:00:00.000Z`, end: `${day}T23:59:59.999Z` };
  }
  if (/^(?:unverified|false|no|0)$/i.test(trimmed)) return { state: "unverified" };
  throw new EtudeError("expected verified or unverified");
}

function reader(p: DatabaseProperty, people: readonly DatabasePerson[] = [], nowIso = new Date().toISOString()) {
  const choices = new Map((p.options ?? []).map((option) => [option.name.toLowerCase(), option]));
  const extra: DatabaseOption[] = [];
  const peopleById = new Map(people.map((person) => [person.id, person.id]));
  const peopleByName = new Map(people.map((person) => [person.name.toLowerCase(), person.id]));
  const peopleByEmail = new Map(people.filter((person) => person.email).map((person) => [person.email!.toLowerCase(), person.id]));

  const optionId = (name: string): string => {
    const key = name.trim().toLowerCase();
    const old = choices.get(key) ?? p.options?.find((o) => o.id === name);
    if (old) return old.id;
    const group = p.type === "status" ? inferStatusGroup(name.trim()) : undefined;
    const color = group ? { todo: "grey", in_progress: "blue", complete: "green" }[group] : "grey";
    const next: DatabaseOption = { id: databaseId(), name: name.trim(), color, ...(group && { group }) };
    choices.set(key, next);
    extra.push(next);
    return next.id;
  };
  const resolvePerson = (token: string): string => {
    const clean = token.trim();
    const lower = clean.toLowerCase();
    return peopleById.get(clean) ?? peopleByName.get(lower) ?? peopleByEmail.get(lower) ?? clean;
  };
  function read(text: string): CellValue {
    if (p.type === "title" || p.type === "text") return text;
    if (!text) return null;
    switch (p.type) {
      case "number": {
        const parsed = parseAmount(text, p.name);
        if (!parsed) throw new EtudeError("expected a number");
        return parsed.n;
      }
      case "checkbox":
        if (!CHECKBOX.test(text.trim()) && text.trim() !== "1" && text.trim() !== "0") throw new EtudeError("expected true or false");
        return /^(?:true|yes|1)$/i.test(text.trim());
      case "date": {
        const value = parseDateValue(text);
        if (value) return value;
        throw new EtudeError("expected YYYY-MM-DD or ISO date");
      }
      case "select": case "status":
        if (text.trim() === "[]") return null;
        return optionId(text);
      case "multi_select": return listValue(text).map(optionId);
      case "person": {
        const ids = [...new Set(listValue(text).map(resolvePerson).filter(Boolean))];
        return p.limit === 1 && ids.length > 1 ? ids.slice(0, 1) : ids;
      }
      case "verification": return parseVerificationText(text, nowIso);
      case "files": case "relation": return listValue(text);
      default: return text;
    }
  }
  return { extra, read };
}

/** Match existing columns by name. Calculations regenerate, and row numbers always advance. */
export function importCsv(db: DatabaseDoc, text: string, types?: PropertyType[]): DatabaseDoc {
  const { headers, rows, types: inferred, existing, analyses } = plan(db, text);
  if (types && types.length !== headers.length) throw new EtudeError("give one type per column");
  const incoming: Partial<DatabaseRow>[] = rows.map(() => ({ props: {} }));
  const nowIso = new Date().toISOString();
  let result = db;
  for (const [i, name] of headers.entries()) {
    let p = existing[i];
    if (!p) {
      const type = types?.[i] ?? inferred[i];
      if (isComputed(type)) throw new EtudeError("cannot import data into a computed property");
      const meta = analyses[i];
      const extraProp: Partial<DatabaseProperty> = {};
      if (type === "number" && meta.numberFormat === "percent") {
        extraProp.format = "percent";
        extraProp.max = 100;
      } else if (type === "number" && meta.numberFormat === "currency" && meta.currency) {
        extraProp.format = "currency";
        extraProp.currency = meta.currency;
      }
      result = addProperty(result, { name, type, ...extraProp });
      p = result.properties[result.properties.length - 1];
    } else if (p.type === "title" && !db.rows.length && p.name !== name) {
      result = editProperty(result, p.id, { name });
    }
    if (isComputed(p.type)) continue;
    const { extra, read } = reader(p, result.people, nowIso);
    for (const [j, fields] of rows.entries()) {
      try {
        incoming[j].props![p.id] = read(fields[i]);
      } catch (e) {
        throw new EtudeError(`CSV record ${j + 2}, ${name}: ${(e as Error).message}`);
      }
    }
    if (extra.length) result = editProperty(result, p.id, { options: [...p.options ?? [], ...extra] });
  }
  return addRows(result, incoming, null);
}

function personDisplay(id: string, people: ReadonlyMap<string, string>): string {
  return people.get(id) ?? id;
}

function exportValue(
  p: DatabaseProperty,
  row: DatabaseRow,
  value: unknown,
  people: ReadonlyMap<string, string>,
  nowIso: string,
): string {
  const raw = row.props[p.id];
  if (p.type === "button") return "";
  if (p.type === "created_by") {
    const actor = typeof value === "string" && value ? value : row.createdBy;
    return actor ? personDisplay(actor, people) : "";
  }
  if (p.type === "last_edited_by") {
    const actor = typeof value === "string" && value ? value : row.updatedBy;
    return actor ? personDisplay(actor, people) : "";
  }
  if (p.type === "relation" || p.type === "files") {
    if (raw == null || (Array.isArray(raw) && raw.length === 0)) return "";
    return JSON.stringify(raw);
  }
  if (p.type === "multi_select") {
    if (raw == null || (Array.isArray(raw) && raw.length === 0)) return "";
    if (Array.isArray(value) && value.length === 0) return "";
    return JSON.stringify(value);
  }
  if (p.type === "person") {
    if (raw == null || (Array.isArray(raw) && raw.length === 0)) return "";
    const list = Array.isArray(value) && value.length > 0
      ? value.map((item) => personDisplay(String(item), people))
      : Array.isArray(raw)
        ? raw.map((id) => personDisplay(id, people))
        : [];
    if (!list.length) return "";
    return list.some((s) => s.includes(",")) ? JSON.stringify(list) : list.join(", ");
  }
  if (p.type === "verification") {
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || !("state" in raw)) return "";
    if (raw.state === "verified") {
      if (raw.end) {
        const endDay = raw.end.slice(0, 10);
        return verificationStatus(raw, nowIso) === "expired" ? `Expired ${endDay}` : `Verified until ${endDay}`;
      }
      return "Verified";
    }
    return "Unverified";
  }
  if (p.type === "date") {
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || "state" in raw) return "";
    if (raw.includeTime !== undefined && raw.includeTime !== (raw.start.includes("T") || !!raw.end?.includes("T"))) {
      return JSON.stringify(raw);
    }
    return raw.start + (raw.end ? " → " + raw.end : "");
  }
  return typeof value === "number" ? String(value) : formatValue(p, value);
}

function viewColumns(db: DatabaseDoc, viewId: string): DatabaseProperty[] {
  const view = db.views.find((v) => v.id === viewId);
  if (!view) throw new EtudeError("unknown database view", 404);
  const hidden = new Set(view.hidden ?? []);
  const byId = new Map(db.properties.map((p) => [p.id, p]));
  const ordered: DatabaseProperty[] = [];
  const seen = new Set<string>();
  for (const id of view.propertyOrder ?? []) {
    const p = byId.get(id);
    if (p && !seen.has(p.id)) {
      seen.add(p.id);
      if (!hidden.has(p.id)) ordered.push(p);
    }
  }
  for (const p of db.properties) {
    if (!seen.has(p.id) && !hidden.has(p.id)) ordered.push(p);
  }
  return ordered;
}

export function databaseToCsv(db: DatabaseDoc, databases?: Record<string, DatabaseDoc>, options?: { viewId?: string }): string {
  const columns = options?.viewId ? viewColumns(db, options.viewId) : db.properties;
  const result = options?.viewId
    ? queryDatabase(db, { viewId: options.viewId, databases })
    : queryDatabase(db, { all: true, databases });
  const people = new Map((db.people ?? []).map((person) => [person.id, person.name]));
  const nowIso = new Date().toISOString();
  return serializeCsv([
    columns.map((p) => p.name),
    ...result.rows.map((r) => columns.map((p) => exportValue(p, r, result.values[r.id][p.id], people, nowIso))),
  ]);
}

export function databaseToMarkdown(db: DatabaseDoc, docToMarkdown: (doc: DocNode) => string, databases?: Record<string, DatabaseDoc>): string {
  const result = queryDatabase(db, { all: true, databases });
  const people = new Map((db.people ?? []).map((person) => [person.id, person.name]));
  const nowIso = new Date().toISOString();
  const line = (cells: string[]) => "| " + cells.map((s) => s.replaceAll("\\", "\\\\").replaceAll("|", "\\|").replace(/\r\n?|\n/g, "<br>")).join(" | ") + " |";
  const out = db.description ? [db.description, ""] : [];
  out.push(line(db.properties.map((p) => p.name)), line(db.properties.map(() => "---")));
  for (const row of result.rows) {
    out.push(line(db.properties.map((p) => {
      if (p.type === "verification" || p.type === "person" || p.type === "created_by" || p.type === "last_edited_by" || p.type === "button") {
        return exportValue(p, row, result.values[row.id][p.id], people, nowIso);
      }
      return formatValue(p, result.values[row.id][p.id]);
    })));
  }
  for (const row of result.rows) {
    const body = docToMarkdown(row.doc).trim();
    if (body) out.push("", "## " + (rowTitle(db, row).replace(/[\r\n]+/g, " ") || "Untitled"), "", body);
  }
  return out.join("\n") + "\n";
}
