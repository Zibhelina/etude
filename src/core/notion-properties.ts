import { inferColumn, inferStatusGroup, parseAmount, parseCsv, parseDatePart, parseDateValue } from "./database-csv.ts";
import {
  addRows, emptyDatabase, type CellValue, type DatabaseDoc, type DatabaseOption, type DatabasePerson,
  type DatabaseProperty, type DatabaseVerification, type PropertyType,
} from "./database.ts";
import { EtudeError } from "./errors.ts";
import type { Warn } from "./notion-types.ts";
import { linkId } from "./notion-archive.ts";

/** Split at the end of each link, since row titles can contain commas and parentheses. */
export function notionReferences(value: string): { title: string; href: string }[] {
  const links = [];
  let start = 0;
  for (const match of value.matchAll(/\(((?:[^()\r\n]|\([^()\r\n]*\))+)\)\s*(?:,|$)/g)) {
    const href = match[1].trim();
    const page = /^https?:\/\//i.test(href) ? linkId(href) : /^(?![a-z]+:|\/\/).+\.md(?:[?#].*)?$/i.test(href);
    if (!page) continue;
    const title = value.slice(start, match.index).trim().replace(/^\[(.*)\]$/s, "$1");
    links.push({ title, href });
    start = match.index + match[0].length;
  }
  return value.slice(start).trim() ? [] : links;
}

const palette = ["blue", "green", "gold", "purple", "orange", "teal", "red", "pink"];

interface RowMeta {
  uniqueId?: number;
  created?: string;
  updated?: string;
  createdBy?: string;
  updatedBy?: string;
}

interface ColumnContext {
  rowMeta: RowMeta[];
  people: DatabasePerson[];
  hasUniqueId: boolean;
  ensurePerson: (raw: string) => string;
}

function parsePersonToken(raw: string): { name: string; email?: string } | undefined {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128 || /[\r\n]/.test(trimmed)) return;
  if (/^https?:\/\//i.test(trimmed)) return;
  const bracket = /^(.+?)\s*[<(]([^@\s<>()]+@[^@\s<>()]+\.[^@\s<>()]+)[>)]$/.exec(trimmed);
  if (bracket) {
    const name = bracket[1].trim();
    const email = bracket[2].trim();
    return { name: name || email, email };
  }
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmed)) {
    return { name: trimmed, email: trimmed };
  }
  return { name: trimmed };
}

function parseNotionVerification(text: string): DatabaseVerification | undefined {
  const trimmed = text.trim();
  if (!trimmed) return;
  if (/^unverified$/i.test(trimmed)) return { state: "unverified" };
  const verified = /^verified(?:\s+until\s+(.+))?$/i.exec(trimmed);
  if (verified) {
    if (!verified[1]) return { state: "verified", end: null };
    const end = parseDatePart(verified[1]);
    if (!end) return;
    return { state: "verified", end };
  }
  const expired = /^expired(?:\s+(?:on\s+)?(.+))?$/i.exec(trimmed);
  if (expired) {
    if (!expired[1]) return { state: "verified", end: "1970-01-01T00:00:00.000Z" };
    const end = parseDatePart(expired[1]);
    if (!end) return;
    return { state: "verified", end };
  }
  return;
}

function toIsoTimestamp(start: string): string {
  return start.includes("T") ? start : start + "T00:00:00.000Z";
}

const BUTTON_HEADER = /^(?:button|action)s?$|\bbutton\b/i;
const CREATED_BY_HEADER = /^created by$/i;
const LAST_EDITED_BY_HEADER = /^(?:last )?edited by$/i;
const CREATED_TIME_HEADER = /^created(?: time)?$/i;
const LAST_EDITED_TIME_HEADER = /^last edited(?: time)?$/i;
const VERIFICATION_HEADER = /^verification$/i;
const PERSON_HEADER = /^(?:assignee|owner|person|people|writer|author|reviewer|lead|responsible|assigned to)$/i;
const UNIQUE_ID_HEADER = /^(?:id|task id|issue id|item id|ticket id|unique id)$/i;
const FREE_TEXT_HEADER = /^(?:text|description|notes?|comments?|summary|details|content|location|address|city|place|company|organization|organisation|author|title|headline|bio|caption|quote|excerpt|body|message|feedback|remarks?)$/i;
const REGION_COMMA = /,\s*(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC|PR|VI|GU|AB|BC|MB|NB|NL|NS|NT|NU|ON|PE|QC|SK|YT)(?:\s+\d{5}(?:-\d{4})?)?$/;
const ENTITY_SUFFIX_COMMA = /,\s*(?:Inc\.?|LLC|Ltd\.?|Corp\.?|Co\.?|Jr\.?|Sr\.?|PhD|MD)\b/i;

function detectUniqueIds(name: string, values: string[], nonempty: string[]): { prefix?: string; nums: (number | undefined)[] } | undefined {
  const prefixed = /^([A-Z][A-Z0-9_]{0,15})-([1-9]\d*)$/;
  const firstPref = prefixed.exec(nonempty[0]);
  if (firstPref) {
    const prefix = firstPref[1];
    const seen = new Set<number>();
    const nums: (number | undefined)[] = [];
    for (const v of values) {
      if (!v) { nums.push(undefined); continue; }
      const m = prefixed.exec(v);
      if (!m || m[1] !== prefix) return;
      const n = Number(m[2]);
      if (!Number.isSafeInteger(n) || n < 1 || seen.has(n)) return;
      seen.add(n);
      nums.push(n);
    }
    return { prefix, nums };
  }
  if (UNIQUE_ID_HEADER.test(name)) {
    const seen = new Set<number>();
    const nums: (number | undefined)[] = [];
    for (const v of values) {
      if (!v) { nums.push(undefined); continue; }
      if (!/^[1-9]\d*$/.test(v)) return;
      const n = Number(v);
      if (!Number.isSafeInteger(n) || n < 1 || seen.has(n)) return;
      seen.add(n);
      nums.push(n);
    }
    return { nums };
  }
  return;
}

function shouldSplitCommaTokens(nonempty: string[]): boolean {
  if (!nonempty.some((v) => v.includes(","))) return false;
  let totalTokens = 0;
  let maxTokensInRow = 0;
  const distinct = new Set<string>();
  for (const value of nonempty) {
    if (value.length > 40 || /[\r\n]/.test(value)) return false;
    if (REGION_COMMA.test(value) || ENTITY_SUFFIX_COMMA.test(value)) return false;
    const parts = value.split(",").map((s) => s.trim());
    if (parts.length > maxTokensInRow) maxTokensInRow = parts.length;
    for (const token of parts) {
      if (!token || token.length > 32 || /[.:@/!?()]/.test(token) || /^\d/.test(token)) return false;
      if (token.split(/\s+/).length > 3) return false;
      totalTokens++;
      distinct.add(token.toLowerCase());
    }
  }
  const hasRepeats = nonempty.length >= 2 && totalTokens > distinct.size;
  return hasRepeats || maxTokensInRow >= 3;
}

type ResolveFile = (path: string) => string | undefined;
function column(
  p: DatabaseProperty,
  raw: string[],
  resolveFile: ResolveFile,
  warn: Warn,
  partial: Set<string>,
  ctx: ColumnContext,
): CellValue[] | undefined {
  const values = raw.map((s) => s.trim());
  const nonempty = values.filter(Boolean);
  const read = (type: PropertyType, parse: (value: string) => CellValue = (v) => v) => {
    p.type = type;
    return values.map((value) => value ? parse(value) : null);
  };
  const status = /^(?:status|state)$/i.test(p.name);
  const multi = /^(?:tags|labels|multi[ _-]?select)$/i.test(p.name);
  const select = /^(?:select|priority|category|type|group|stage|tag|label|color)$/i.test(p.name);
  const files = /^(?:files?(?: & media)?|media|attachments?|images?|photos?)$/i.test(p.name);
  const phone = /\b(?:phone|mobile|tel|telephone)\b/i.test(p.name);
  const personHeader = PERSON_HEADER.test(p.name);

  if (!nonempty.length) {
    if (BUTTON_HEADER.test(p.name)) {
      warn("button", p.name);
      p.type = "button";
      p.buttonLabel = p.name;
      p.actions = [];
      return undefined;
    }
    if (CREATED_BY_HEADER.test(p.name)) { p.type = "created_by"; return undefined; }
    if (LAST_EDITED_BY_HEADER.test(p.name)) { p.type = "last_edited_by"; return undefined; }
    if (CREATED_TIME_HEADER.test(p.name)) { p.type = "created_time"; return undefined; }
    if (LAST_EDITED_TIME_HEADER.test(p.name)) { p.type = "last_edited_time"; return undefined; }
    if (VERIFICATION_HEADER.test(p.name)) return read("verification");
    if (personHeader) return read("person");
    if (status) p.options = emptyDatabase().properties.find((prop) => prop.type === "status")!.options;
    else if (multi || select) p.options = [];
    if (status || multi || select) return read(status ? "status" : multi ? "multi_select" : "select");
    if (files || phone) return read(files ? "files" : "phone");
    if (/^(?:date|due|due date|deadline)$/i.test(p.name)) return read("date");
    if (/^(?:checkbox|done|checked)$/i.test(p.name)) return read("checkbox");
    return raw;
  }

  // Keep the original reference text until every target row has an id.
  if (nonempty.some((v) => v.includes("(") && notionReferences(v).length)) return raw;

  // Unique ID (prefixed e.g. TASK-1 or integer ID header).
  if (!ctx.hasUniqueId) {
    const uid = detectUniqueIds(p.name, values, nonempty);
    if (uid) {
      p.type = "unique_id";
      if (uid.prefix) p.prefix = uid.prefix;
      ctx.hasUniqueId = true;
      uid.nums.forEach((n, j) => { if (n !== undefined) ctx.rowMeta[j].uniqueId = n; });
      return undefined;
    }
  }

  // Created by / Last edited by -> populate row metadata & db.people.
  if (CREATED_BY_HEADER.test(p.name) && nonempty.every((v) => !!parsePersonToken(v))) {
    p.type = "created_by";
    values.forEach((v, j) => { if (v) ctx.rowMeta[j].createdBy = ctx.ensurePerson(v); });
    return undefined;
  }
  if (LAST_EDITED_BY_HEADER.test(p.name) && nonempty.every((v) => !!parsePersonToken(v))) {
    p.type = "last_edited_by";
    values.forEach((v, j) => { if (v) ctx.rowMeta[j].updatedBy = ctx.ensurePerson(v); });
    return undefined;
  }

  // Created time / Last edited time -> preserve row timestamps.
  if (CREATED_TIME_HEADER.test(p.name) && nonempty.every((s) => !!parseDateValue(s))) {
    p.type = "created_time";
    values.forEach((v, j) => {
      if (v) ctx.rowMeta[j].created = toIsoTimestamp(parseDateValue(v)!.start);
    });
    return undefined;
  }
  if (LAST_EDITED_TIME_HEADER.test(p.name) && nonempty.every((s) => !!parseDateValue(s))) {
    p.type = "last_edited_time";
    values.forEach((v, j) => {
      if (v) ctx.rowMeta[j].updated = toIsoTimestamp(parseDateValue(v)!.start);
    });
    return undefined;
  }

  // Verification column.
  if (VERIFICATION_HEADER.test(p.name) && nonempty.every((s) => !!parseNotionVerification(s))) {
    return read("verification", (v) => parseNotionVerification(v)!);
  }

  if (nonempty.every((s) => /^(?:yes|no|true|false|☑|☐)$/i.test(s))) return read("checkbox", (v) => /^(?:yes|true|☑)$/i.test(v));
  if (nonempty.every((s) => parseDateValue(s))) return read("date", (v) => parseDateValue(v)!);
  if (nonempty.every((v) => (phone || /^\+|[ ()]|^\d{3}-\d{3,4}-\d{4}$/.test(v)) &&
    /^\+?[\d.() -]+$/.test(v) && /^\d{7,15}$/.test(v.replace(/\D/g, "")))) return read("phone");
  const amounts = values.map((v) => v ? parseAmount(v, p.name) : null);
  if (amounts.every((v) => v !== undefined)) {
    const units = new Set(amounts.flatMap((v) => v?.unit ?? []));
    if (units.size > 1) {
      warn("units", p.name);
      return raw;
    }
    const [unit] = units;
    p.type = "number";
    if (unit === "%") {
      p.format = "percent";
      p.max = 100;
      if (/^(progress|completion)$/i.test(p.name)) p.display = "bar";
    } else if (unit) {
      p.format = "currency";
      p.currency = unit;
    }
    return amounts.map((v) => v?.n ?? null);
  }

  // Person header with short names or emails (checked before bare email so Assignee with emails becomes person).
  if (personHeader) {
    const personLists = values.map((v) => {
      if (!v) return null;
      if (REGION_COMMA.test(v) || ENTITY_SUFFIX_COMMA.test(v)) return undefined;
      const tokens = v.split(",").map((s) => s.trim()).filter(Boolean);
      if (!tokens.length) return undefined;
      for (const tok of tokens) {
        if (!parsePersonToken(tok) || tok.length > 64 || /[;!?]/.test(tok) || tok.split(/\s+/).length > 5) return undefined;
      }
      return tokens;
    });
    if (personLists.every((item) => item !== undefined)) {
      p.type = "person";
      return personLists.map((tokens) => tokens ? [...new Set(tokens.map((tok) => ctx.ensurePerson(tok)))] : null);
    }
  }

  const inferred = inferColumn(nonempty);
  if (inferred === "url" || inferred === "email") return read(inferred);
  if (files || nonempty.every((v) => /\.[a-z\d]{1,10}\)?$/i.test(v))) {
    let missing = 0;
    const cells = values.map((value) => {
      if (!value) return null;
      // A comma inside an exported file name is not always URL-escaped.
      const direct = resolveFile(value);
      if (direct) return [direct];
      const paths = value.split(",").map((v) => v.trim()).filter(Boolean);
      return paths.flatMap((path) => {
        const file = resolveFile(/\(([^()]+)\)$/.exec(path)?.[1] ?? path);
        if (!file) missing++;
        return file ?? [];
      });
    });
    const found = cells.some((cell) => cell?.length);
    if (missing && (files || found)) warn("missingFiles", p.name + " (" + missing + ")");
    if (found) {
      if (missing) partial.add(p.id);
      p.type = "files";
      return cells;
    }
    if (files) return raw;
  }
  if (FREE_TEXT_HEADER.test(p.name)) return raw;
  const split = !status && (multi || (!select && shouldSplitCommaTokens(nonempty)));
  if (!status && !multi && !select && inferred !== "select" && !split) return raw;
  const list = (v: string) => split ? v.split(",").map((s) => s.trim()) : [v];
  const options = new Map<string, DatabaseOption>();
  for (const value of nonempty) {
    for (const name of list(value)) {
      if (!name || name === "[]" || name.length > 256 || /[\r\n]/.test(name)) return raw;
      if (!multi && !select && !status && (name.length > 48 || /[.:@/!?()]/.test(name) || /^\d/.test(name))) return raw;
      const key = name.toLowerCase();
      if (options.has(key)) continue;
      if (options.size >= 5000) return raw;
      const option: DatabaseOption = { id: "o" + options.size, name, color: palette[options.size % palette.length] };
      if (status) {
        option.group = inferStatusGroup(name);
        option.color = { todo: "grey", in_progress: "blue", complete: "green" }[option.group];
      }
      options.set(key, option);
    }
  }
  p.options = [...options.values()];
  const id = (s: string) => options.get(s.toLowerCase())!.id;
  return split ? read("multi_select", (v) => list(v).map(id)) : read(status ? "status" : "select", id);
}

export function notionDatabase(text: string, resolveFile: ResolveFile, warn: Warn): DatabaseDoc {
  const [headers, ...rows] = parseCsv(text);
  if (!headers) throw new EtudeError("CSV needs a header row");
  for (const [i, row] of rows.entries()) {
    if (row.length !== headers.length) throw new EtudeError(`CSV record ${i + 2} has ${row.length} fields, expected ${headers.length}`);
  }
  const db = emptyDatabase();
  const title = Math.max(0, headers.findIndex((name) => /^(?:name|title)$/i.test(name.trim())));
  const names = new Set<string>();
  const partial = new Set<string>();
  const records = rows.map(() => ({ props: {} as Record<string, CellValue> }));
  const people: DatabasePerson[] = [];
  const peopleByKey = new Map<string, string>();
  const ctx: ColumnContext = {
    rowMeta: rows.map(() => ({})),
    people,
    hasUniqueId: false,
    ensurePerson(rawValue: string): string {
      const parsed = parsePersonToken(rawValue) ?? { name: rawValue.trim() };
      const nameKey = parsed.name.toLowerCase();
      const emailKey = parsed.email?.toLowerCase();
      const hit = peopleByKey.get(nameKey) ?? (emailKey ? peopleByKey.get(emailKey) : undefined);
      if (hit) return hit;
      if (people.length >= 500) return parsed.name;
      const id = "u" + people.length;
      const person: DatabasePerson = {
        id,
        name: parsed.name,
        ...(parsed.email && { email: parsed.email }),
        color: palette[people.length % palette.length],
      };
      people.push(person);
      peopleByKey.set(nameKey, id);
      if (emailKey) peopleByKey.set(emailKey, id);
      return id;
    },
  };
  db.properties = headers.map((header, i) => {
    const base = header.trim() || `Column ${i + 1}`;
    let name = base;
    for (let n = 2; names.has(name.toLowerCase()); n++) name = `${base} (${n})`;
    names.add(name.toLowerCase());
    const p: DatabaseProperty = i === title ? { id: "title", name, type: "title" } : { id: "p" + i, name, type: "text" };
    const raw = rows.map((row) => row[i]);
    const cells = i === title ? raw : column(p, raw, resolveFile, warn, partial, ctx);
    if (cells) cells.forEach((value, j) => { records[j].props[p.id] = value; });
    return p;
  });
  // Keep the full exported values for attachments that could only be partially recovered.
  for (const [i, p] of db.properties.slice().entries()) {
    if (!partial.has(p.id)) continue;
    const base = p.name.slice(0, 232) + " (Notion)";
    let name = base;
    for (let n = 2; names.has(name.toLowerCase()); n++) name = base + " " + n;
    names.add(name.toLowerCase());
    const original: DatabaseProperty = { id: "raw" + i, name, type: "text" };
    db.properties.push(original);
    records.forEach((r, j) => { r.props[original.id] = rows[j][i]; });
  }
  const group = db.properties.find((p) => p.type === "status") ?? db.properties.find((p) => p.type === "select");
  const date = db.properties.find((p) => p.type === "date");
  for (const view of db.views) {
    if (view.layout === "table") {
      view.widths = {};
      for (const p of db.properties) {
        if (p.type === "title") view.widths[p.id] = 216;
        if (p.type === "files") view.widths[p.id] = 104;
      }
    }
    if (view.group) {
      if (group) view.group = { propertyId: group.id };
      else delete view.group;
    }
    if (view.dateId) {
      if (date) view.dateId = date.id;
      else delete view.dateId;
    }
  }
  const out = addRows(db, records, null);
  if (people.length) out.people = people;
  if (ctx.hasUniqueId) {
    let maxId = ctx.rowMeta.reduce((m, meta) => (meta.uniqueId !== undefined && meta.uniqueId > m ? meta.uniqueId : m), 0);
    for (let j = 0; j < out.rows.length; j++) {
      out.rows[j].uniqueId = ctx.rowMeta[j].uniqueId ?? ++maxId;
    }
    out.nextUniqueId = maxId + 1;
  }
  for (let j = 0; j < out.rows.length; j++) {
    const meta = ctx.rowMeta[j];
    if (meta.created) out.rows[j].created = meta.created;
    if (meta.updated) out.rows[j].updated = meta.updated;
    if (meta.createdBy) out.rows[j].createdBy = meta.createdBy;
    if (meta.updatedBy) out.rows[j].updatedBy = meta.updatedBy;
  }
  return out;
}
