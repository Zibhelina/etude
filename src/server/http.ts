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

/** Lowercase MIME type without parameters (`application/json; charset=utf-8` → `application/json`). */
export function mimeEssence(contentType: string | null | undefined): string {
  return (contentType ?? "").split(";")[0].trim().toLowerCase();
}

/**
 * Parses a JSON request body. An empty body resolves to `{}` so endpoints with optional fields keep working;
 * malformed or non-object JSON throws a 400 EtudeError instead of turning into a 500 or silent `{}`.
 */
export async function body<T = any>(c: Context): Promise<T> {
  let text: string;
  try {
    text = await c.req.text();
  } catch {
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
