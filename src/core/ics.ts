// The agenda as an iCalendar file (RFC 5545), for a one-way import into a calendar app. Pure, and without Node APIs.
import type { AgendaItem } from "./agenda.ts";

/** A TEXT value: backslash, semicolon, comma and line breaks escaped, other control characters (but tabs) dropped. */
export const icsText = (s: string) =>
  s
    .replace(/[\\;,]/g, "\\$&")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");

/** A content line cut into lines of at most 75 octets of UTF-8, never inside a character. */
export function foldLine(line: string): string {
  let out = "", size = 0;
  for (const ch of line) {
    const c = ch.codePointAt(0)!;
    const octets = c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
    if (size + octets > 75) {
      out += "\r\n ";
      size = 1;
    }
    out += ch;
    size += octets;
  }
  return out;
}

const utc = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");

/** YYYY-MM-DD, `add` days later, as an iCalendar DATE. */
function day(date: string, add = 0): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + add)).toISOString().slice(0, 10).replace(/-/g, "");
}

/** Anything but letters, digits, "." and "-" as _hex_, so two sources never share a UID. */
const uidPart = (s: string) => s.replace(/[^A-Za-z0-9.-]/g, (c) => `_${c.charCodeAt(0).toString(16)}_`);

/** One VEVENT per item. `deckId` gives what stays the same about an exam's deck when it's renamed. */
export function agendaToIcs(items: AgendaItem[], opts: { now: Date; deckId: (deck: string) => string }): string {
  const stamp = utc(opts.now);
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Etude//Agenda//EN", "CALSCALE:GREGORIAN"];
  for (const i of items) {
    const uid = i.kind === "exam" ? `exam-${uidPart(opts.deckId(i.deck))}` : `task-${uidPart(i.noteId)}/${uidPart(i.cardId)}${i.propertyId ? "/" + uidPart(i.propertyId) : ""}`;
    lines.push("BEGIN:VEVENT", `UID:${uid}@etude.study`, `DTSTAMP:${stamp}`);
    if (i.kind === "exam") {
      const start = new Date(i.at);
      lines.push(`DTSTART:${utc(start)}`, `DTEND:${utc(new Date(start.getTime() + 3600_000))}`, `SUMMARY:${icsText(`Exam: ${i.title}`)}`, `DESCRIPTION:${icsText(i.deck)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${day(i.date)}`, `DTEND;VALUE=DATE:${day(i.end ?? i.date, 1)}`, `SUMMARY:${icsText(i.title)}`, `DESCRIPTION:${icsText(`${i.board} · ${i.column}`)}`);
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
