// Shared HTTP request parsing helpers for the Hono server and its route modules.
import type { Context } from "hono";
import { EtudeError } from "../core/errors.ts";

/** Keep numeric strings compatible without letting true or [1] select the first record. */
export function positiveId(value: unknown, field: string): number {
  const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n <= 0) throw new EtudeError(`${field} must be a positive integer`);
  return n;
}

export function optionalFlag(value: unknown, field: string): boolean {
  if (value !== undefined && typeof value !== "boolean") throw new EtudeError(`${field} must be a boolean`);
  return value === true;
}

/** A whole number from a JSON body or query. Anything else (NaN, null, 1.5) is refused before it reaches SQLite. */
export function integerField(value: unknown, field: string): number {
  const n = typeof value === "string" && /^-?\d+$/.test(value) ? Number(value) : value;
  if (typeof n !== "number" || !Number.isSafeInteger(n)) throw new EtudeError(`${field} must be an integer`, 400);
  return n;
}

/** A place in a list: a whole number from 0, or nothing (the end). */
export function optionalIndex(value: unknown, field = "index"): number | undefined {
  if (value === undefined || value === null) return undefined;
  const n = integerField(value, field);
  if (n < 0) throw new EtudeError(`${field} must be 0 or more`, 400);
  return n;
}

export function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new EtudeError(`${field} must be a non-empty string`, 400);
  return value;
}

/** Refuses a value that isn't text, so a number or an object is never saved as "123" or "[object Object]". */
export function checkOptionalText(fields: Record<string, unknown>): void {
  for (const [field, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null && typeof value !== "string") throw new EtudeError(`${field} must be a string`, 400);
  }
}

/** Lowercase MIME type without parameters (`application/json; charset=utf-8` → `application/json`). */
export function mimeEssence(contentType: string | null | undefined): string {
  return (contentType ?? "").split(";")[0].trim().toLowerCase();
}

/** The most JSON one request may carry. Above every limit the routes check themselves; imports ask for more. */
export const MAX_JSON_BYTES = 64 * 1024 * 1024;
export const MAX_IMPORT_JSON_BYTES = 512 * 1024 * 1024;

/**
 * Parses a JSON request body. An empty body resolves to `{}` so endpoints with optional fields keep working;
 * malformed or non-object JSON throws a 400 EtudeError instead of turning into a 500 or silent `{}`.
 * More than `maxBytes` is refused with 413 while it's still being read.
 * Fields are `unknown`; name a `T` only where the core function that receives them checks their values.
 */
export async function body<T = Record<string, unknown>>(c: Context, maxBytes = MAX_JSON_BYTES): Promise<T> {
  let text: string;
  try {
    text = new TextDecoder().decode(await readBody(c.req.raw, maxBytes));
  } catch (e) {
    if (e instanceof EtudeError) throw e;
    throw new EtudeError("request body must be JSON", 400);
  }
  if (!text.trim()) return {} as T;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new EtudeError("request body must be JSON", 400);
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new EtudeError("request body must be a JSON object", 400);
  }
  return parsed as T;
}

/**
 * Streams a raw request body into a Buffer, refusing it with 413 as soon as `Content-Length` or the
 * bytes read exceed `maxBytes`.
 */
export async function readBody(req: Request, maxBytes: number, tooLargeMessage = "request body is too large"): Promise<Buffer<ArrayBuffer>> {
  const declared = Number(req.headers.get("content-length") ?? NaN);
  if (Number.isFinite(declared) && declared > maxBytes) throw new EtudeError(tooLargeMessage, 413);
  // Firefox has no Request.body, and the browser build answers its own requests there.
  if (req.body === undefined) {
    const whole = Buffer.from(await (req as Request).arrayBuffer());
    if (whole.byteLength > maxBytes) throw new EtudeError(tooLargeMessage, 413);
    return whole;
  }
  const reader = req.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new EtudeError(tooLargeMessage, 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}
