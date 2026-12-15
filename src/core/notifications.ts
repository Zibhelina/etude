import type { SqlRunResult, SqlValue } from "./sql-types.ts";
import { EtudeError } from "./errors.ts";

// Keep the shared input and result types independent of Node's database drivers.
interface NotificationStorage {
  run(sql: string, ...args: SqlValue[]): SqlRunResult;
  all<T>(sql: string, ...args: SqlValue[]): T[];
  get<T>(sql: string, ...args: SqlValue[]): T | undefined;
  tx<T>(fn: () => T): T;
}

export const INBOX_LIMIT = 200;
export const NOTIFICATION_KINDS = ["info", "done", "warn", "error"] as const;

export interface NotificationInput {
  title: string;
  body?: string;
  kind?: typeof NOTIFICATION_KINDS[number];
  chatId?: string;
  noteId?: string;
  route?: string;
  silent?: boolean;
}

export interface InboxNotification extends Required<Omit<NotificationInput, "chatId" | "noteId" | "route">> {
  id: string;
  chatId: string | null;
  noteId: string | null;
  route: string | null;
  source: string;
  created: number;
  readAt: number | null;
  dismissedAt: number | null;
}

export interface NotificationQuery {
  unread?: boolean;
  limit?: number;
}

function checkedText(value: unknown, name: string, max: number, multiline = false): string {
  if (typeof value !== "string") throw new EtudeError(`${name} must be a string`);
  if (/\p{Cc}/u.test(multiline ? value.replace(/[\r\n\t]/g, "") : value)) throw new EtudeError(`Invalid ${name}`);
  const text = multiline ? value : value.trim();
  if ((!multiline && !text) || text.length > max * 2 || [...text].length > max) throw new EtudeError(`Invalid ${name} (maximum ${max} characters)`);
  return text;
}

export function validateNotification(input: NotificationInput) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new EtudeError("Expected a notification");
  const allowed = ["title", "body", "kind", "silent", "route", "chatId", "noteId"];
  if (Object.keys(input).some((key) => !allowed.includes(key))) throw new EtudeError("Unknown notification field");
  const { title, body = "", kind = "info", silent = false, route, chatId, noteId } = input;
  if (!NOTIFICATION_KINDS.includes(kind)) throw new EtudeError("Invalid notification kind");
  if (typeof silent !== "boolean") throw new EtudeError("silent must be a boolean");
  if (route !== undefined) {
    const path = checkedText(route, "route", 2048);
    if (path !== route || /^\/%2f/i.test(path) || !/^\/(?!\/)/.test(path) || path.includes("\\") || /%(?:0[0-9a-f]|1[0-9a-f]|7f|5c)/i.test(path)
      || new URL(path, "https://etude.invalid").pathname.startsWith("//")) throw new EtudeError("Expected an internal app route");
  }
  return {
    title: checkedText(title, "title", 160), body: checkedText(body, "body", 600, true), kind, silent,
    route: route ?? null,
    chatId: chatId === undefined ? null : checkedText(chatId, "chatId", 200),
    noteId: noteId === undefined ? null : checkedText(noteId, "noteId", 200),
  };
}

export function sendNotification(db: NotificationStorage, input: NotificationInput, source: string, id: string): InboxNotification {
  const fields = validateNotification(input);
  return db.tx(() => {
    const n = { ...fields, id, source, created: Date.now(), readAt: null, dismissedAt: null };
    db.run(`INSERT INTO notifications(id,title,body,kind,chat_id,note_id,route,silent,source,created)
            VALUES (?,?,?,?,?,?,?,?,?,?)`, n.id, n.title, n.body, n.kind, n.chatId, n.noteId, n.route, Number(n.silent), source, n.created);
    // Keep unread items first. Even a producer that nobody reads cannot grow the database indefinitely.
    db.run(`DELETE FROM notifications WHERE rowid IN (
      SELECT rowid FROM notifications WHERE id <> ?
      ORDER BY dismissed_at IS NULL DESC, read_at IS NULL DESC, created DESC, rowid DESC LIMIT -1 OFFSET ?
    )`, id, INBOX_LIMIT - 1);
    return n;
  });
}

export function listNotifications(db: NotificationStorage, query: NotificationQuery = {}): InboxNotification[] {
  if (!query || typeof query !== "object" || Array.isArray(query)) throw new EtudeError("Expected notification filters");
  const { unread = false, limit = 50 } = query;
  if (typeof unread !== "boolean" || !Number.isInteger(limit) || limit < 1 || limit > INBOX_LIMIT) throw new EtudeError("Expected unread and a limit from 1 to 200");
  return db.all<Omit<InboxNotification, "silent"> & { silent: number }>(
    `SELECT id,title,body,kind,chat_id AS chatId,note_id AS noteId,route,silent,source,created,read_at AS readAt,dismissed_at AS dismissedAt
     FROM notifications WHERE dismissed_at IS NULL ${unread ? "AND read_at IS NULL" : ""}
     ORDER BY created DESC, rowid DESC LIMIT ?`, limit,
  ).map((n) => ({ ...n, silent: !!n.silent }));
}

export function unreadNotificationCount(db: NotificationStorage): number {
  return db.get<{ n: number }>("SELECT count(*) AS n FROM notifications WHERE dismissed_at IS NULL AND read_at IS NULL")!.n;
}

export function updateNotifications(db: NotificationStorage, action: "read" | "dismiss", target: { id: string } | "all") {
  return db.tx(() => {
    const column = action === "read" ? "read_at" : "dismissed_at";
    const result = target === "all"
      ? db.run(`UPDATE notifications SET ${column} = ? WHERE dismissed_at IS NULL${action === "read" ? " AND read_at IS NULL" : ""}`, Date.now())
      : db.run(`UPDATE notifications SET ${column} = coalesce(${column}, ?) WHERE id = ? AND dismissed_at IS NULL`, Date.now(), checkedText(target.id, "id", 200));
    if (target !== "all" && !result.changes) throw new EtudeError("Notification not found", 404);
    return { ok: true, unread: unreadNotificationCount(db) };
  });
}
