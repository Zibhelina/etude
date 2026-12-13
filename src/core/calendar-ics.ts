// RFC 5545 iCalendar (.ics) parser, exporter, and SSRF-safe external subscription fetcher.
// Parsing and exporting are pure and run in both Node and the serverless SQLite-WASM browser worker.
import { EtudeError } from "./errors.ts";
import { foldLine, icsText } from "./ics.ts";
import { addDays, formatDay, isValidDay, resolveTimezone, utcToWallClock, wallClockToUtc } from "./calendar-time.ts";

export interface ParsedIcsEvent {
  uid: string;
  title: string;
  description: string;
  location: string;
  url: string;
  startAt: string;
  endAt: string;
  allDay: boolean;
  timezone: string;
  rrule: string | null;
  exdates: string[];
  recurrenceId: string | null;
  status: "confirmed" | "tentative" | "cancelled";
  color: string | null;
  reminders: number[];
}

export interface ParsedIcsCalendar {
  name: string | null;
  description: string | null;
  timezone: string | null;
  events: ParsedIcsEvent[];
}

export interface IcsExportCalendar {
  id: string;
  name: string;
  description?: string;
}

export interface IcsExportEvent {
  id: string;
  calendarId: string;
  uid: string;
  title: string;
  description: string;
  location: string;
  url: string;
  startAt: string;
  endAt: string;
  allDay: boolean;
  timezone: string;
  rrule: string | null;
  exdates: string[];
  recurrenceId: string | null;
  status: "confirmed" | "tentative" | "cancelled";
  color: string | null;
  reminders: number[];
  createdAt?: string;
  updatedAt?: string;
}

interface ContentLine {
  name: string;
  params: Record<string, string>;
  value: string;
}

const MAX_ICS_BYTES = 10 * 1024 * 1024;
const DEFAULT_SYNC_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_REDIRECTS = 5;
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

/** Unescapes RFC 5545 TEXT values in one pass so `\\n` stays literal `\n`. */
export function unescapeIcsText(s: string): string {
  return s.replace(/\\([\\;,nN])/g, (_, ch: string) => (ch === "n" || ch === "N" ? "\n" : ch));
}

/** Unfolds RFC 5545 continuation lines (`CRLF`/`LF` followed by a single space or tab). */
export function unfoldIcs(raw: string): string[] {
  const cleaned = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  return cleaned.replace(/\n[ \t]/g, "").split("\n").filter((l) => l.length > 0);
}

/** Parses one unfolded content line, respecting double-quoted parameter values. */
function parseContentLine(line: string): ContentLine | null {
  let colon = -1;
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ":" && !inQuotes) {
      colon = i;
      break;
    }
  }
  if (colon <= 0) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);

  const parts: string[] = [];
  let cur = "";
  inQuotes = false;
  for (let i = 0; i < head.length; i++) {
    const ch = head[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      cur += ch;
    } else if (ch === ";" && !inQuotes) {
      parts.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  parts.push(cur);

  const name = parts[0].trim().toUpperCase();
  if (!name) return null;
  const params: Record<string, string> = {};
  for (let i = 1; i < parts.length; i++) {
    const eq = parts[i].indexOf("=");
    if (eq <= 0) continue;
    const pk = parts[i].slice(0, eq).trim().toUpperCase();
    let pv = parts[i].slice(eq + 1).trim();
    if (pv.length >= 2 && pv.startsWith('"') && pv.endsWith('"')) pv = pv.slice(1, -1);
    params[pk] = pk in params ? `${params[pk]},${pv}` : pv;
  }
  return { name, params, value };
}

/** Parses an RFC 5545 ISO-8601 duration such as `PT1H30M`, `-PT15M`, `P2D`, `-P1W`. */
export function parseIcsDuration(raw: string): { sign: 1 | -1; ms: number; days: number } | null {
  const duration = durationParts(raw);
  if (!duration) return null;
  const { sign, ms, days } = duration;
  return { sign, ms, days };
}

function durationParts(raw: string) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(raw.trim());
  if (!m) return null;
  const [, sgn, w, d, h, mi, s] = m;
  if (!w && !d && !h && !mi && !s) return null;
  const sign: 1 | -1 = sgn === "-" ? -1 : 1;
  const weeks = Number(w ?? 0);
  const days = Number(d ?? 0);
  const hours = Number(h ?? 0);
  const mins = Number(mi ?? 0);
  const secs = Number(s ?? 0);
  const totalDays = weeks * 7 + days;
  const ms = ((totalDays * 24 + hours) * 60 + mins) * 60_000 + secs * 1000;
  if (!Number.isSafeInteger(ms)) return null;
  return { sign, ms, nominalDays: totalDays, days: totalDays + (hours > 0 || mins > 0 || secs > 0 ? 1 : 0) };
}

function parseIcsDateToken(
  token: string,
  params: Record<string, string>,
  fallbackTz: string | null,
): { value: string; allDay: boolean; timezone: string } | null {
  const v = token.trim();
  const valueType = (params.VALUE ?? "").toUpperCase();
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (valueType === "DATE" || dateOnly) {
    const m = dateOnly ?? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (!m) return null;
    const day = `${m[1]}-${m[2]}-${m[3]}`;
    if (!isValidDay(day)) return null;
    return { value: day, allDay: true, timezone: "" };
  }
  const dt = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i.exec(v);
  if (!dt) return null;
  const year = Number(dt[1]);
  const month = Number(dt[2]);
  const day = Number(dt[3]);
  const hour = Number(dt[4]);
  const minute = Number(dt[5]);
  const second = Number(dt[6] ?? 0);
  if (!isValidDay(formatDay(year, month, day))) return null;
  if (hour > 23 || minute > 59 || second > 60) return null;
  const clampedSec = Math.min(59, second);
  if (dt[7]) {
    return {
      value: new Date(Date.UTC(year, month - 1, day, hour, minute, clampedSec)).toISOString(),
      allDay: false,
      timezone: "UTC",
    };
  }
  const rawTz = params.TZID ?? fallbackTz ?? "";
  const resolved = rawTz ? resolveTimezone(rawTz) : null;
  if (resolved) {
    const ms = wallClockToUtc({ year, month, day, hour, minute, second: clampedSec }, resolved);
    return { value: new Date(ms).toISOString(), allDay: false, timezone: resolved };
  }
  const localMs = new Date(year, month - 1, day, hour, minute, clampedSec, 0).getTime();
  return { value: new Date(localMs).toISOString(), allDay: false, timezone: "" };
}

function sanitizeEventUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const u = new URL(trimmed);
    if (u.protocol === "http:" || u.protocol === "https:" || u.protocol === "mailto:") return u.toString();
  } catch {
    // Drop invalid or unsafe schemes like javascript:
  }
  return "";
}

function stableFallbackUid(startAt: string, title: string, index: number): string {
  const slug = `${startAt}-${title}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
  return `imported-${slug || "event"}-${index}@etude.local`;
}

/** Parses an RFC 5545 iCalendar string into calendar metadata and normalized VEVENT entries. */
export function parseIcs(text: string, opts: { requireComplete?: boolean } = {}): ParsedIcsCalendar {
  if (typeof text !== "string") throw new EtudeError("iCalendar text must be a string", 400);
  const lines = unfoldIcs(text);
  const stack: string[] = [];
  let complete = false;
  const malformed = () => { throw new EtudeError("incomplete or invalid calendar feed", 502); };

  let calName: string | null = null;
  let calDesc: string | null = null;
  let calTz: string | null = null;
  const events: ParsedIcsEvent[] = [];

  interface DraftEvent {
    uid: string;
    title: string;
    description: string;
    location: string;
    url: string;
    dtstart: { value: string; allDay: boolean; timezone: string } | null;
    dtend: { value: string; allDay: boolean; timezone: string } | null;
    duration: ReturnType<typeof durationParts>;
    rrule: string | null;
    exdates: string[];
    recurrenceId: string | null;
    status: "confirmed" | "tentative" | "cancelled";
    color: string | null;
    reminders: Set<number>;
  }

  let cur: DraftEvent | null = null;
  let inAlarm = false;
  let alarmTrigger: { raw: string; params: Record<string, string> } | null = null;
  let fallbackIndex = 0;

  const commitAlarm = () => {
    if (!cur || !alarmTrigger) return;
    const valType = (alarmTrigger.params.VALUE ?? "").toUpperCase();
    const related = (alarmTrigger.params.RELATED ?? "START").toUpperCase();
    if (valType !== "DATE-TIME" && related === "START") {
      const dur = parseIcsDuration(alarmTrigger.raw);
      if (dur && (dur.sign === -1 || dur.ms === 0)) {
        const mins = Math.round(dur.ms / 60_000);
        if (mins >= 0 && mins <= 60 * 24 * 365) cur.reminders.add(mins);
      }
    }
    alarmTrigger = null;
  };

  const commitEvent = () => {
    if (!cur || !cur.dtstart) {
      if (opts.requireComplete) malformed();
      cur = null;
      return;
    }
    const allDay = cur.dtstart.allDay;
    const startAt = cur.dtstart.value;
    let endAt: string;
    if (cur.dtend) {
      if (allDay) {
        const endDay = cur.dtend.allDay ? cur.dtend.value : cur.dtend.value.slice(0, 10);
        endAt = endDay > startAt ? endDay : addDays(startAt, 1);
      } else {
        const startMs = new Date(startAt).getTime();
        const endMs = cur.dtend.allDay ? new Date(`${cur.dtend.value}T00:00:00.000Z`).getTime() : new Date(cur.dtend.value).getTime();
        endAt = endMs >= startMs ? new Date(endMs).toISOString() : startAt;
      }
    } else if (cur.duration && cur.duration.sign === 1) {
      if (allDay) {
        endAt = addDays(startAt, Math.max(1, cur.duration.days));
      } else {
        // RFC 5545 adds days in wall time before adding elapsed hours, minutes and seconds.
        const { ms, nominalDays } = cur.duration;
        let base = Date.parse(startAt);
        if (nominalDays) {
          const zone = cur.dtstart.timezone;
          const wall = utcToWallClock(base, zone);
          base = wallClockToUtc({ ...wall, day: wall.day + nominalDays }, zone);
        }
        const end = new Date(base + (ms - nominalDays * 86_400_000));
        if (!Number.isFinite(end.getTime())) throw new EtudeError("invalid calendar duration", 400);
        endAt = end.toISOString();
      }
    } else {
      endAt = allDay ? addDays(startAt, 1) : startAt;
    }

    const uid = cur.uid.trim() || stableFallbackUid(startAt, cur.title, ++fallbackIndex);
    const exdates = [...new Set(cur.exdates)].sort();
    const reminders = [...cur.reminders].sort((a, b) => a - b);

    events.push({
      uid,
      title: cur.title || "(Untitled)",
      description: cur.description,
      location: cur.location,
      url: cur.url,
      startAt,
      endAt,
      allDay,
      timezone: allDay ? "" : cur.dtstart.timezone,
      rrule: cur.rrule,
      exdates,
      recurrenceId: cur.recurrenceId,
      status: cur.status,
      color: cur.color,
      reminders,
    });
    cur = null;
  };

  for (const rawLine of lines) {
    const parsed = parseContentLine(rawLine);
    if (!parsed) {
      if (opts.requireComplete && rawLine.trim()) malformed();
      continue;
    }
    const { name, params, value } = parsed;
    if (opts.requireComplete && !stack.length && name !== "BEGIN") malformed();

    if (name === "BEGIN") {
      const comp = value.trim().toUpperCase();
      if (opts.requireComplete && ((!stack.length && comp !== "VCALENDAR") ||
        (comp === "VCALENDAR" && stack.length) || (comp === "VEVENT" && stack.length !== 1))) malformed();
      stack.push(comp);
      if (comp === "VEVENT" && stack.length === 2 && stack[0] === "VCALENDAR") {
        cur = {
          uid: "",
          title: "",
          description: "",
          location: "",
          url: "",
          dtstart: null,
          dtend: null,
          duration: null,
          rrule: null,
          exdates: [],
          recurrenceId: null,
          status: "confirmed",
          color: null,
          reminders: new Set(),
        };
      } else if (comp === "VALARM" && cur && stack.at(-2) === "VEVENT") {
        inAlarm = true;
        alarmTrigger = null;
      }
      continue;
    }

    if (name === "END") {
      const comp = value.trim().toUpperCase();
      if (opts.requireComplete && stack.at(-1) !== comp) malformed();
      if (comp === "VCALENDAR" && stack.length === 1) complete = true;
      if (comp === "VALARM" && inAlarm) {
        commitAlarm();
        inAlarm = false;
      } else if (comp === "VEVENT" && cur && stack.at(-1) === "VEVENT") {
        commitEvent();
      }
      if (stack.at(-1) === comp) stack.pop();
      continue;
    }

    if (stack.length === 1 && stack[0] === "VCALENDAR") {
      if (name === "X-WR-CALNAME" || name === "NAME") calName = unescapeIcsText(value).trim() || calName;
      else if (name === "X-WR-CALDESC" || name === "DESCRIPTION") calDesc = unescapeIcsText(value).trim() || calDesc;
      else if (name === "X-WR-TIMEZONE") calTz = resolveTimezone(value) ?? calTz;
      continue;
    }

    if (inAlarm) {
      if (name === "TRIGGER") alarmTrigger = { raw: value.trim(), params };
      continue;
    }

    if (!cur || stack.at(-1) !== "VEVENT") continue;

    switch (name) {
      case "UID":
        cur.uid = value.trim();
        break;
      case "SUMMARY":
        cur.title = unescapeIcsText(value).trim();
        break;
      case "DESCRIPTION":
        cur.description = unescapeIcsText(value);
        break;
      case "LOCATION":
        cur.location = unescapeIcsText(value).trim();
        break;
      case "URL":
        cur.url = sanitizeEventUrl(value);
        break;
      case "DTSTART":
        cur.dtstart = parseIcsDateToken(value, params, calTz);
        break;
      case "DTEND":
        cur.dtend = parseIcsDateToken(value, params, calTz);
        break;
      case "DURATION":
        cur.duration = durationParts(value);
        break;
      case "RRULE": {
        const rule = value.trim().replace(/^RRULE:/i, "").toUpperCase();
        if (rule) cur.rrule = rule;
        break;
      }
      case "EXDATE":
        for (const tok of value.split(",")) {
          const ex = parseIcsDateToken(tok, params, calTz);
          if (ex) cur.exdates.push(ex.value);
        }
        break;
      case "RECURRENCE-ID": {
        const rec = parseIcsDateToken(value, params, calTz);
        if (!rec && opts.requireComplete) malformed();
        if (rec) cur.recurrenceId = rec.value;
        break;
      }
      case "STATUS": {
        const st = value.trim().toUpperCase();
        if (st === "TENTATIVE") cur.status = "tentative";
        else if (st === "CANCELLED") cur.status = "cancelled";
        else cur.status = "confirmed";
        break;
      }
      case "COLOR": {
        const c = value.trim();
        if (HEX_COLOR_RE.test(c)) cur.color = c.toLowerCase();
        break;
      }
    }
  }

  if (opts.requireComplete && (!complete || stack.length)) malformed();
  return { name: calName, description: calDesc, timezone: calTz, events };
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const pad4 = (n: number) => String(n).padStart(4, "0");
const formatUtcIcs = (iso: string) => new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, "");
const formatDateIcs = (day: string) => day.replace(/-/g, "");
const formatWallIcs = (iso: string, tz: string) => {
  const w = utcToWallClock(new Date(iso).getTime(), tz);
  return `${pad4(w.year)}${pad2(w.month)}${pad2(w.day)}T${pad2(w.hour)}${pad2(w.minute)}${pad2(w.second)}`;
};

function formatTrigger(minutes: number): string {
  if (minutes <= 0) return "PT0S";
  if (minutes % (60 * 24 * 7) === 0) return `-P${minutes / (60 * 24 * 7)}W`;
  if (minutes % (60 * 24) === 0) return `-P${minutes / (60 * 24)}D`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  if (hours > 0 && rem > 0) return `-PT${hours}H${rem}M`;
  if (hours > 0) return `-PT${hours}H`;
  return `-PT${rem}M`;
}

/** Exports one or more calendars and their raw events as an RFC 5545 iCalendar string (CRLF + 75-octet folding). */
export function exportCalendarIcs(
  calendars: IcsExportCalendar[],
  events: IcsExportEvent[],
  opts: { now?: Date } = {},
): string {
  const stamp = formatUtcIcs((opts.now ?? new Date()).toISOString());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Etude//Calendar//EN",
    "CALSCALE:GREGORIAN",
  ];
  if (calendars.length === 1) {
    lines.push(`X-WR-CALNAME:${icsText(calendars[0].name)}`);
    if (calendars[0].description) lines.push(`X-WR-CALDESC:${icsText(calendars[0].description)}`);
  } else {
    lines.push("X-WR-CALNAME:Etude Calendar");
  }

  for (const ev of events) {
    const uid = ev.uid.trim() || `${ev.id}@etude.study`;
    const tz = !ev.allDay && ev.timezone && ev.timezone !== "UTC" ? resolveTimezone(ev.timezone) : null;
    lines.push("BEGIN:VEVENT", `UID:${uid.replace(/[\r\n]/g, "")}`, `DTSTAMP:${stamp}`);
    if (ev.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${formatDateIcs(ev.startAt)}`, `DTEND;VALUE=DATE:${formatDateIcs(ev.endAt)}`);
    } else if (tz) {
      lines.push(`DTSTART;TZID=${tz}:${formatWallIcs(ev.startAt, tz)}`, `DTEND;TZID=${tz}:${formatWallIcs(ev.endAt, tz)}`);
    } else {
      lines.push(`DTSTART:${formatUtcIcs(ev.startAt)}`, `DTEND:${formatUtcIcs(ev.endAt)}`);
    }
    lines.push(`SUMMARY:${icsText(ev.title)}`);
    if (ev.description) lines.push(`DESCRIPTION:${icsText(ev.description)}`);
    if (ev.location) lines.push(`LOCATION:${icsText(ev.location)}`);
    if (ev.url) lines.push(`URL:${ev.url.replace(/[\r\n]/g, "")}`);
    lines.push(`STATUS:${ev.status.toUpperCase()}`);
    if (ev.rrule) lines.push(`RRULE:${ev.rrule.replace(/^RRULE:/i, "").replace(/[\r\n]/g, "")}`);
    if (ev.recurrenceId) {
      if (isValidDay(ev.recurrenceId)) lines.push(`RECURRENCE-ID;VALUE=DATE:${formatDateIcs(ev.recurrenceId)}`);
      else if (tz) lines.push(`RECURRENCE-ID;TZID=${tz}:${formatWallIcs(ev.recurrenceId, tz)}`);
      else lines.push(`RECURRENCE-ID:${formatUtcIcs(ev.recurrenceId)}`);
    }
    if (ev.exdates.length > 0) {
      const dateEx = ev.exdates.filter((d) => isValidDay(d));
      const dtEx = ev.exdates.filter((d) => !isValidDay(d));
      if (dateEx.length) lines.push(`EXDATE;VALUE=DATE:${dateEx.map(formatDateIcs).join(",")}`);
      if (dtEx.length) lines.push(`EXDATE:${dtEx.map(formatUtcIcs).join(",")}`);
    }
    if (ev.color && HEX_COLOR_RE.test(ev.color)) lines.push(`COLOR:${ev.color}`);
    if (ev.createdAt) lines.push(`CREATED:${formatUtcIcs(ev.createdAt)}`);
    if (ev.updatedAt) lines.push(`LAST-MODIFIED:${formatUtcIcs(ev.updatedAt)}`);
    for (const mins of ev.reminders) {
      if (!Number.isFinite(mins) || mins < 0) continue;
      lines.push(
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        `TRIGGER:${formatTrigger(Math.round(mins))}`,
        `DESCRIPTION:${icsText(ev.title)}`,
        "END:VALARM",
      );
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

// ---------------------------------------------------------------------------
// SSRF protection & external .ics subscription fetch (Node server only)
// ---------------------------------------------------------------------------

export type DnsLookupFn = (hostname: string) => Promise<{ address: string; family: number }[]>;

/** Normalizes Apple `webcal://` / `webcals://` links to `https://`. */
export function normalizeSubscriptionUrl(raw: string): string {
  const s = raw.trim();
  if (/^webcals?:\/\//i.test(s)) return s.replace(/^webcals?:\/\//i, "https://");
  return s;
}

function parseIpv4(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return [nums[0], nums[1], nums[2], nums[3]];
}

function isPrivateIpv4([a, b, c]: [number, number, number, number]): boolean {
  if (a === 0) return true; // 0.0.0.0/8 ("this network")
  if (a === 10) return true; // 10.0.0.0/8 (RFC 1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT RFC 6598)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local & cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC 1918)
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 (IETF protocol assignments)
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 88 && c === 99) return true; // 192.88.99.0/24 (6to4 relay)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC 1918)
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmarking)
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 (TEST-NET-2)
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 (TEST-NET-3)
  if (a >= 224) return true; // multicast (224/4), reserved (240/4), broadcast
  return false;
}

function parseIpv6Groups(raw: string): number[] | null {
  let ip = raw.toLowerCase().replace(/^\[|\]$/g, "");
  const zone = ip.indexOf("%");
  if (zone >= 0) ip = ip.slice(0, zone);
  if (!ip.includes(":")) return null;

  // Handle trailing dotted IPv4 segment (e.g. ::ffff:127.0.0.1)
  const lastColon = ip.lastIndexOf(":");
  const tail = ip.slice(lastColon + 1);
  if (tail.includes(".")) {
    const v4 = parseIpv4(tail);
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    ip = `${ip.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const all = [...left, ...new Array<string>(missing).fill("0"), ...right];
  const groups: number[] = [];
  for (const g of all) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    groups.push(parseInt(g, 16));
  }
  return groups;
}

/** True when `ip` is a loopback, private, link-local, CGNAT, ULA, metadata, multicast, or reserved address. */
export function isPrivateIp(ip: string): boolean {
  const cleaned = ip.trim().replace(/^\[|\]$/g, "");
  const v4 = parseIpv4(cleaned);
  if (v4) return isPrivateIpv4(v4);
  const g = parseIpv6Groups(cleaned);
  if (!g) return true; // Unparseable IP literal fails closed.

  const allZero = g.every((x) => x === 0);
  if (allZero) return true; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1
  // IPv4-mapped (::ffff:0:0/96) and IPv4-compatible (::/96)
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) {
    return isPrivateIpv4([(g[6] >> 8) & 0xff, g[6] & 0xff, (g[7] >> 8) & 0xff, g[7] & 0xff]);
  }
  // IPv4-translated (::ffff:0:0:0/96)
  if (g.slice(0, 4).every((x) => x === 0) && g[4] === 0xffff && g[5] === 0) {
    return isPrivateIpv4([(g[6] >> 8) & 0xff, g[6] & 0xff, (g[7] >> 8) & 0xff, g[7] & 0xff]);
  }
  // NAT64 well-known (64:ff9b::/96) and local-use (64:ff9b:1::/48)
  if (g[0] === 0x0064 && g[1] === 0xff9b) {
    if (g[2] === 1) return true;
    if (g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
      return isPrivateIpv4([(g[6] >> 8) & 0xff, g[6] & 0xff, (g[7] >> 8) & 0xff, g[7] & 0xff]);
    }
  }
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true; // 100::/64 discard
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // 2001:db8::/32 documentation
  if (g[0] === 0x2002) {
    // 6to4 embeds IPv4 in groups 1 and 2
    return isPrivateIpv4([(g[1] >> 8) & 0xff, g[1] & 0xff, (g[2] >> 8) & 0xff, g[2] & 0xff]);
  }
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local (ULA)
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 deprecated site-local
  if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

/** Syntactically validates a subscription URL without performing DNS resolution. */
export function parseSubscriptionUrl(rawUrl: string): URL {
  const normalized = normalizeSubscriptionUrl(rawUrl);
  let u: URL;
  try {
    u = new URL(normalized);
  } catch {
    throw new EtudeError("subscription URL is not a valid URL", 400);
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new EtudeError("subscription URL must use http:, https:, or webcal:", 400);
  }
  if (u.username || u.password) {
    throw new EtudeError("subscription URL must not contain embedded credentials", 400);
  }
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) throw new EtudeError("subscription URL must include a hostname", 400);
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new EtudeError(`subscription host "${host}" is not allowed (private or local address)`, 400);
  }
  const bare = host.replace(/^\[|\]$/g, "");
  if (parseIpv4(bare) || bare.includes(":")) {
    if (isPrivateIp(bare)) {
      throw new EtudeError(`subscription address "${bare}" is not allowed (private or reserved IP)`, 400);
    }
  }
  return u;
}

async function defaultDnsLookup(hostname: string): Promise<{ address: string; family: number }[]> {
  const { lookup } = await import("node:dns/promises");
  return lookup(hostname, { all: true, verbatim: true });
}

/** Validates a subscription URL and resolves its DNS records to block private/internal targets (SSRF guard). */
export async function assertSafeSubscriptionUrl(rawUrl: string, opts: { lookup?: DnsLookupFn } = {}): Promise<URL> {
  return (await resolveSubscription(rawUrl, opts.lookup)).url;
}

async function resolveSubscription(rawUrl: string, resolve: DnsLookupFn = defaultDnsLookup) {
  const u = parseSubscriptionUrl(rawUrl);
  const host = u.hostname.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
  if (parseIpv4(host) || host.includes(":")) return { url: u, records: [{ address: host, family: host.includes(":") ? 6 : 4 }] };
  let records: { address: string; family: number }[];
  try {
    records = await resolve(host);
  } catch (err) {
    throw new EtudeError(`could not resolve subscription host "${host}": ${(err as Error).message}`, 502);
  }
  if (!records.length) {
    throw new EtudeError(`subscription host "${host}" resolved to no addresses`, 502);
  }
  for (const r of records) {
    if (isPrivateIp(r.address)) {
      throw new EtudeError(`subscription host "${host}" resolved to a blocked private/internal IP`, 400);
    }
  }
  return { url: u, records };
}

type FeedResponse = Pick<Response, "status" | "ok" | "headers" | "body">;

/** Use the validated addresses for the connection itself, retaining the URL host for HTTP and TLS. */
function requestFeed(target: Awaited<ReturnType<typeof resolveSubscription>>, signal: AbortSignal, headers: Record<string, string>): Promise<FeedResponse> {
  const { url, records } = target;
  const http = url.protocol === "https:" ? process.getBuiltinModule("node:https") : process.getBuiltinModule("node:http");
  const { Readable } = process.getBuiltinModule("node:stream");
  return new Promise((resolve, reject) => {
    const options: import("node:http").RequestOptions = {
      agent: false, signal, headers,
      lookup: (_host, opts, done) => {
        if (opts.all) done(null, records);
        else done(null, records[0].address, records[0].family);
      },
    };
    http.get(url, options, (res) => {
      const status = res.statusCode ?? 0;
      const headers = new Headers();
      if (res.headers.location) headers.set("location", res.headers.location);
      if (res.headers["content-length"]) headers.set("content-length", res.headers["content-length"]);
      resolve({ status, ok: status >= 200 && status < 300, headers, body: Readable.toWeb(res) as Response["body"] });
    }).on("error", reject);
  });
}

/**
 * Downloads an external `.ics` feed with strict SSRF protection, manual redirect validation,
 * timeout (default 15 s), and response size cap (default 10 MB). Refuses in browser builds.
 */
export async function fetchSubscribedIcs(
  rawUrl: string,
  opts: {
    lookup?: DnsLookupFn;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    maxBytes?: number;
    maxRedirects?: number;
  } = {},
): Promise<string> {
  if (typeof process !== "undefined" && (process.platform as string) === "browser") {
    throw new EtudeError(
      "External .ics calendar subscriptions require the desktop server because browsers block cross-origin feeds. Import and export .ics files work offline.",
      501,
    );
  }
  const timeoutMs = opts.timeoutMs ?? DEFAULT_SYNC_TIMEOUT_MS;
  const maxBytes = opts.maxBytes ?? MAX_ICS_BYTES;
  const maxRedirects = opts.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const signal = AbortSignal.timeout(Math.max(0, timeoutMs));
  const timedOut = () => new EtudeError("calendar subscription request timed out", 504);
  const failure = (err: unknown) => signal.aborted || (err as Error).name === "TimeoutError"
    ? timedOut() : new EtudeError(`calendar subscription fetch failed: ${(err as Error).message}`, 502);
  let current = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (signal.aborted || timeoutMs <= 0) throw timedOut();
    let onTimeout: () => void;
    const timeout = new Promise<never>((_, reject) => {
      onTimeout = () => reject(timedOut());
      signal.addEventListener("abort", onTimeout, { once: true });
    });
    const target = await Promise.race([resolveSubscription(current, opts.lookup), timeout])
      .finally(() => signal.removeEventListener("abort", onTimeout));
    const headers = { Accept: "text/calendar, text/plain;q=0.9, */*;q=0.1", "User-Agent": "Etude-Calendar/1.0" };
    let res: FeedResponse;
    try {
      res = opts.fetchImpl
        ? await opts.fetchImpl(target.url.toString(), { method: "GET", redirect: "manual", headers, signal })
        : await requestFeed(target, signal, headers);
    } catch (err) {
      throw failure(err);
    }

    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => {});
      const loc = res.headers.get("location");
      if (!loc) throw new EtudeError(`calendar subscription redirect (${res.status}) missing Location header`, 502);
      if (hop === maxRedirects) throw new EtudeError(`calendar subscription exceeded ${maxRedirects} redirects`, 502);
      try {
        current = new URL(normalizeSubscriptionUrl(loc), target.url).toString();
      } catch {
        throw new EtudeError("invalid calendar subscription redirect", 502);
      }
      continue;
    }

    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new EtudeError(`calendar subscription returned HTTP ${res.status}`, 502);
    }

    const declared = Number(res.headers.get("content-length") ?? NaN);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await res.body?.cancel().catch(() => {});
      throw new EtudeError(`calendar feed is too large (limit ${Math.round(maxBytes / (1024 * 1024))} MB)`, 413);
    }

    const reader = res.body?.getReader();
    if (!reader) return "";
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new EtudeError(`calendar feed is too large (limit ${Math.round(maxBytes / (1024 * 1024))} MB)`, 413);
        }
        chunks.push(value);
      }
    } catch (err) {
      if (err instanceof EtudeError) throw err;
      throw failure(err);
    } finally {
      reader.releaseLock();
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder("utf-8").decode(merged);
  }

  throw new EtudeError("calendar subscription redirect loop", 502);
}
