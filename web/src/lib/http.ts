import { etudeFetch } from "./transport.ts";

/** Parse JSON without throwing on malformed input (e.g. HTML proxy errors or corrupted localStorage). */
export function safeJsonParse<T = unknown>(text: string | null | undefined): T | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/** Decode a URI component without throwing URIError on malformed percent sequences. */
export function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export interface JsonRequestOptions {
  raw?: Blob;
  signal?: AbortSignal;
  keepalive?: boolean;
  headers?: Record<string, string>;
}

/**
 * Send an authenticated Etude API request with consistent JSON framing and safe response parsing.
 * Non-GET/HEAD requests without a raw Blob always send `Content-Type: application/json` and at least `{}`
 * to satisfy the server's strict CSRF/MIME checks.
 */
export async function jsonFetch<T = unknown>(
  method: string,
  path: string,
  body?: unknown,
  opts?: JsonRequestOptions,
): Promise<{ res: Response; data: T | null }> {
  const upper = method.toUpperCase();
  const raw = opts?.raw;
  const json = raw || body !== undefined || upper === "GET" || upper === "HEAD" ? body : {};
  const headers: Record<string, string> = { ...(opts?.headers ?? {}) };
  if (raw) {
    if (!headers["Content-Type"]) headers["Content-Type"] = "application/octet-stream";
  } else if (json !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  const res = await etudeFetch(path, {
    method: upper,
    headers,
    body: raw ?? (json !== undefined ? JSON.stringify(json) : undefined),
    signal: opts?.signal,
    keepalive: opts?.keepalive,
  });
  const text = await res.text();
  const data = safeJsonParse<T>(text);
  return { res, data };
}
