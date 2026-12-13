import {
  addProperty, addRows, databaseId, editProperty, isComputed, isDatabaseDate, rowTitle,
  type CellValue, type DatabaseDoc, type DatabaseOption, type DatabaseProperty, type DatabaseRow, type PropertyType,
} from "./database.ts";
import { formatValue, queryDatabase } from "./database-query.ts";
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
const CHECKBOX = /^(?:true|false|yes|no)$/i;
function dateParts(value: string): { start: string; end?: string; includeTime?: boolean } | undefined {
  if (value.startsWith("{")) {
    try {
      const date = JSON.parse(value);
      if (isDatabaseDate(date?.start) && (date.end === undefined || isDatabaseDate(date.end))) return date;
    } catch {
      return;
    }
  }
  const [start, end, ...other] = value.split(" → ");
  if (other.length || !isDatabaseDate(start) || (end !== undefined && !isDatabaseDate(end))) return;
  return { start, ...(end && { end }), ...(start.includes("T") && { includeTime: true }) };
}
export function inferColumn(values: string[]): PropertyType {
  const nonempty = values.filter((v) => v !== "");
  if (!nonempty.length) return "text";
  if (nonempty.every((x) => NUMERIC.test(x) && Number.isFinite(Number(x)) && (!Number.isInteger(Number(x)) || Number.isSafeInteger(Number(x))))) return "number";
  if (nonempty.every((x) => CHECKBOX.test(x))) return "checkbox";
  if (nonempty.every((x) => !!dateParts(x))) return "date";
  if (nonempty.every((x) => /^https?:\/\/[^\s]+$/i.test(x))) return "url";
  if (nonempty.every((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x))) return "email";
  const distinct = new Set(nonempty);
  if (nonempty.length >= 3 && distinct.size <= Math.min(20, Math.ceil(nonempty.length / 2)) &&
      nonempty.every((x) => x.length <= 48 && x.trim() === x && !/[\r\n]/.test(x))) return "select";
  return "text";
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
  const types = existing.map((p, i) => p?.type ?? inferColumn(rows.map((r) => r[i])));
  if (!existing.some((p) => p?.type === "title")) {
    const unmatched = existing.flatMap((p, i) => p ? [] : [i]);
    const title = unmatched.find((i) => /^(name|title|task|project|item)$/.test(lower[i])) ??
      unmatched.find((i) => types[i] === "text") ?? unmatched[0];
    if (title !== undefined) {
      existing[title] = db.properties.find((p) => p.type === "title");
      types[title] = "title";
    }
  }
  return { headers, rows, types, existing };
}
export function previewCsv(db: DatabaseDoc, text: string) {
  const { headers, rows, types } = plan(db, text);
  return { headers, rows, types };
}

function listValue(text: string): string[] {
  if (!text.startsWith("[")) return text.split(",").map((s) => s.trim()).filter(Boolean);
  try {
    const value: unknown = JSON.parse(text);
    if (Array.isArray(value) && value.every((s) => typeof s === "string")) return value;
  } catch {
    throw new EtudeError("expected a list of strings");
  }
  throw new EtudeError("expected a list of strings");
}

function reader(p: DatabaseProperty) {
  const choices = new Map((p.options ?? []).map((option) => [option.name.toLowerCase(), option]));
  const extra: DatabaseOption[] = [];
  const optionId = (name: string): string => {
    const key = name.trim().toLowerCase();
    const old = choices.get(key) ?? p.options?.find((o) => o.id === name);
    if (old) return old.id;
    const next: DatabaseOption = { id: databaseId(), name: name.trim(), color: "grey", ...(p.type === "status" && { group: "todo" }) };
    choices.set(key, next);
    extra.push(next);
    return next.id;
  };
  function read(text: string): CellValue {
    if (p.type === "title" || p.type === "text") return text;
    if (!text) return null;
    switch (p.type) {
      case "number": {
        const n = Number(text);
        if (!NUMERIC.test(text) || !Number.isFinite(n)) throw new EtudeError("expected a number");
        return n;
      }
      case "checkbox":
        if (!CHECKBOX.test(text) && text !== "1" && text !== "0") throw new EtudeError("expected true or false");
        return /^(?:true|yes|1)$/i.test(text);
      case "date": {
        const value = dateParts(text);
        if (value) return value;
        throw new EtudeError("expected YYYY-MM-DD or ISO date");
      }
      case "select": case "status": return optionId(text);
      case "multi_select": return listValue(text).map(optionId);
      case "files": case "relation": return listValue(text);
      default: return text;
    }
  }
  return { extra, read };
}

/** Match existing columns by name. Calculations regenerate, and row numbers always advance. */
export function importCsv(db: DatabaseDoc, text: string, types?: PropertyType[]): DatabaseDoc {
  const { headers, rows, types: inferred, existing } = plan(db, text);
  if (types && types.length !== headers.length) throw new EtudeError("give one type per column");
  const incoming: Partial<DatabaseRow>[] = rows.map(() => ({ props: {} }));
  let result = db;
  for (const [i, name] of headers.entries()) {
    let p = existing[i];
    if (!p) {
      const type = types?.[i] ?? inferred[i];
      if (isComputed(type)) throw new EtudeError("cannot import data into a computed property");
      result = addProperty(result, { name, type });
      p = result.properties[result.properties.length - 1];
    } else if (p.type === "title" && !db.rows.length && p.name !== name) {
      result = editProperty(result, p.id, { name });
    }
    if (isComputed(p.type)) continue;
    const { extra, read } = reader(p);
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

function exportValue(p: DatabaseProperty, row: DatabaseRow, value: unknown): string {
  const raw = row.props[p.id];
  if (p.type === "relation" || p.type === "files") return raw == null ? "" : JSON.stringify(raw);
  if (p.type === "multi_select") return raw == null ? "" : JSON.stringify(value);
  if (p.type === "date" && raw && typeof raw === "object" && !Array.isArray(raw) && raw.includeTime !== undefined && raw.includeTime !== raw.start.includes("T")) return JSON.stringify(raw);
  return typeof value === "number" ? String(value) : formatValue(p, value);
}
export function databaseToCsv(db: DatabaseDoc, databases?: Record<string, DatabaseDoc>): string {
  const result = queryDatabase(db, { all: true, databases });
  return serializeCsv([db.properties.map((p) => p.name),
    ...result.rows.map((r) => db.properties.map((p) => exportValue(p, r, result.values[r.id][p.id])))]);
}

export function databaseToMarkdown(db: DatabaseDoc, docToMarkdown: (doc: DocNode) => string, databases?: Record<string, DatabaseDoc>): string {
  const result = queryDatabase(db, { all: true, databases });
  const line = (cells: string[]) => "| " + cells.map((s) => s.replaceAll("\\", "\\\\").replaceAll("|", "\\|").replace(/\r\n?|\n/g, "<br>")).join(" | ") + " |";
  const out = db.description ? [db.description, ""] : [];
  out.push(line(db.properties.map((p) => p.name)), line(db.properties.map(() => "---")));
  for (const row of result.rows) out.push(line(db.properties.map((p) => formatValue(p, result.values[row.id][p.id]))));
  for (const row of result.rows) {
    const body = docToMarkdown(row.doc).trim();
    if (body) out.push("", "## " + (rowTitle(db, row).replace(/[\r\n]+/g, " ") || "Untitled"), "", body);
  }
  return out.join("\n") + "\n";
}
