// The transport under every api/* file: one request function, its errors, and a small read cache.
import { translateApiError, t } from "@/lib/i18n";
import { jsonFetch } from "../http";
import { failureOf } from "./failure";
import { settingsCache, type ReadCache, type ReadSlot, type SettingsReads } from "./settings";
import type { SettingsResponse } from "../../../../src/core/settings-contract.ts";
import type { ThemeData } from "./types/app";
import type { BundledPluginInfo, InstalledPluginInfo } from "./types/plugins";

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(translateApiError(message, code));
    this.status = status;
    this.code = code;
  }
}

/** The error for a refused request, from whatever its body says. */
export function apiFailure(res: Response, data: unknown): ApiError {
  const { message, code } = failureOf(data);
  return new ApiError(message ?? (res.statusText || t("error.requestFailed", { status: res.status })), res.status, code);
}

export async function call<T>(method: string, path: string, body?: unknown, raw?: Blob, signal?: AbortSignal): Promise<T> {
  const { res, data } = await jsonFetch<T>(method, path, body, raw || signal ? { ...(raw ? { raw } : {}), ...(signal ? { signal } : {}) } : undefined);
  if (!res.ok) throw apiFailure(res, data);
  return data as T;
}

export const qs = (o: Record<string, string | number | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};

interface CachedReads extends SettingsReads {
  themes: { selected: string; themes: (ThemeData & { builtin: boolean; selected: boolean })[] };
  plugins: { plugins: InstalledPluginInfo[]; bundled: BundledPluginInfo[] };
}

const cache: ReadCache<CachedReads> = settingsCache;

export function read<K extends keyof CachedReads>(key: K, ttl: number, path: string, fresh = false): Promise<CachedReads[K]> {
  const slot: ReadSlot<CachedReads[K]> = cache[key] ??= {};
  if (!fresh) {
    if (slot.hit && Date.now() - slot.hit.at < ttl) return Promise.resolve(slot.hit.value);
    if (slot.pending) return slot.pending;
  }
  const pending = call<CachedReads[K]>("GET", path)
    .then((value) => {
      // Invalidation detaches this slot. Only the newest refresh may publish a result.
      if (slot.pending === pending) slot.hit = { at: Date.now(), value };
      return value;
    })
    .finally(() => {
      if (slot.pending === pending) delete slot.pending;
    });
  slot.pending = pending;
  return pending;
}

export function invalidateApiCache(...keys: string[]) {
  for (const key of Object.keys(cache) as (keyof CachedReads)[]) {
    if (!keys.length || keys.includes(key)) delete cache[key];
  }
}

/** Keep the last snapshot available while Settings revalidates. */
export function peekSettings<T = SettingsResponse>(): (SettingsResponse extends T ? T : SettingsResponse) | null;
export function peekSettings(): SettingsResponse | null {
  return cache.settings?.hit?.value ?? null;
}
