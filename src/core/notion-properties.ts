import { inferColumn, parseCsv } from "./database-csv.ts";
import {
  addRows, emptyDatabase, isDatabaseDate, type CellValue, type DatabaseDate, type DatabaseDoc,
  type DatabaseOption, type DatabaseProperty, type PropertyType,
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

const months = "january february march april may june july august september october november december".split(" ");
const pad = (n: number) => String(n).padStart(2, "0");

// Exported dates are local calendar values. Never parse a month name in the host's locale or time zone.
function datePart(value: string, day?: string): string | undefined {
  if (value.includes("T") && isDatabaseDate(value)) return value;
  const named = /^([a-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})\b/i.exec(value);
  const numeric = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/.exec(value);
  if (named) {
    const name = named[1].toLowerCase();
    const month = months.findIndex((m) => m === name || m.slice(0, 3) === name);
    if (month < 0) return;
    day = named[3] + "-" + pad(month + 1) + "-" + pad(+named[2]);
  } else if (numeric) day = numeric[1] + "-" + pad(+numeric[2]) + "-" + pad(+numeric[3]);
  if (!day || !isDatabaseDate(day)) return;
  const time = value.slice((named ?? numeric)?.[0].length ?? 0).trim();
  if (!time) return day;
  const clock = /^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?\s*(am|pm)?$/i.exec(time);
  if (!clock) return;
  let hour = Number(clock[1]);
  if (clock[4]) {
    if (hour < 1 || hour > 12) return;
    hour = hour % 12 + (clock[4].toLowerCase() === "pm" ? 12 : 0);
  }
  if (hour > 23) return;
  return day + "T" + pad(hour) + ":" + clock[2] + (clock[3] ? ":" + clock[3] : "");
}

function notionDate(text: string): DatabaseDate | undefined {
  const parts = text.split("→", 3).map((v) => v.trim().replace(/^@/, ""));
  const start = datePart(parts[0]);
  if (!start || parts.length > 2) return;
  const date: DatabaseDate = { start };
  if (parts.length === 2) {
    const end = parts[1] && datePart(parts[1], start.slice(0, 10));
    if (!end) return;
    const stamp = (s: string) => Date.parse(s.includes("T") && !/(?:Z|[+-]\d\d:\d\d)$/.test(s) ? s + "Z" : s);
    if (stamp(end) < stamp(start)) return;
    date.end = end;
  }
  if (start.includes("T") || date.end?.includes("T")) date.includeTime = true;
  return date;
}

const currencies = new Map<string, DatabaseProperty["currency"]>([
  ["$", "USD"], ["US$", "USD"], ["€", "EUR"], ["R$", "BRL"], ["CA$", "CAD"], ["C$", "CAD"], ["£", "GBP"],
]);
function amount(value: string) {
  const prefix = /^([+-]?)((?:US|R|CA|C)?\$|€|£)\s*/i.exec(value);
  const percent = value.endsWith("%");
  if (prefix && percent) return;
  const digits = prefix ? prefix[1] + value.slice(prefix[0].length) : percent ? value.slice(0, -1).trimEnd() : value;
  // Keep padded identifiers and amounts unsafe for JavaScript arithmetic as text.
  if (!/^[+-]?(?:(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(digits)) return;
  const n = Number(digits.replaceAll(",", ""));
  if (!Number.isFinite(n) || (Number.isInteger(n) && !Number.isSafeInteger(n))) return;
  return { n, unit: prefix ? currencies.get(prefix[2].toUpperCase()) : percent ? "%" as const : undefined };
}

const palette = ["blue", "green", "gold", "purple", "orange", "teal", "red", "pink"];
function statusGroup(label: string) {
  if (/^(?:done|completed?|finished|closed|shipped|published|resolved|cancelled|canceled)$/i.test(label)) return "complete";
  if (/^(?:in[ -]?progress|doing|started|in review|review|blocked|ongoing|active|working on it)$/i.test(label)) return "in_progress";
  return "todo";
}

type ResolveFile = (path: string) => string | undefined;
function column(p: DatabaseProperty, raw: string[], resolveFile: ResolveFile, warn: Warn, partial: Set<string>): CellValue[] {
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
  if (!nonempty.length) {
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
  if (nonempty.every((s) => /^(?:yes|no|true|false|☑|☐)$/i.test(s))) return read("checkbox", (v) => /^(?:yes|true|☑)$/i.test(v));
  if (nonempty.every((s) => notionDate(s))) return read("date", (v) => notionDate(v)!);
  if (nonempty.every((v) => (phone || /^\+|[ ()]|^\d{3}-\d{3,4}-\d{4}$/.test(v)) &&
    /^\+?[\d.() -]+$/.test(v) && /^\d{7,15}$/.test(v.replace(/\D/g, "")))) return read("phone");
  const amounts = values.map((v) => v ? amount(v) : null);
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
  if (/^(?:text|description|notes?|comments?|summary|details|content)$/i.test(p.name)) return raw;
  const split = !status && (multi || nonempty.some((v) => v.includes(",")));
  if (!status && !multi && !select && inferred !== "select" && !split) return raw;
  const list = (v: string) => split ? v.split(",").map((s) => s.trim()) : [v];
  const options = new Map<string, DatabaseOption>();
  for (const value of nonempty) {
    for (const name of list(value)) {
      if (!name || name.length > 256 || /[\r\n]/.test(name)) return raw;
      if (!multi && !select && !status && (name.length > 48 || /[.:@/!?()]/.test(name) || /^\d/.test(name))) return raw;
      const key = name.toLowerCase();
      if (options.has(key)) continue;
      if (options.size >= 5000) return raw;
      const option: DatabaseOption = { id: "o" + options.size, name, color: palette[options.size % palette.length] };
      if (status) {
        option.group = statusGroup(name);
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
  db.properties = headers.map((header, i) => {
    const base = header.trim() || `Column ${i + 1}`;
    let name = base;
    for (let n = 2; names.has(name.toLowerCase()); n++) name = `${base} (${n})`;
    names.add(name.toLowerCase());
    const p: DatabaseProperty = i === title ? { id: "title", name, type: "title" } : { id: "p" + i, name, type: "text" };
    const raw = rows.map((row) => row[i]);
    const cells = i === title ? raw : column(p, raw, resolveFile, warn, partial);
    cells.forEach((value, j) => { records[j].props[p.id] = value; });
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
  return addRows(db, records, null);
}
