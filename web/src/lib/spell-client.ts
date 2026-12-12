// Main-thread singleton & React hooks for the offline multilingual spelling Web Worker.
// Never spawns a Worker on app boot; initializes lazily on first preload or composer query.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { PlannedLocale } from "../../../src/i18n/locales.ts";
import { useI18n } from "@/lib/i18n";
import { findComposerCorrection, type ComposerCorrection } from "./composer-spellcheck.ts";
import { WORD_CHAR_RE } from "./spell-engine.ts";
import {
  SUPPORTED_SPELL_LOCALES,
  effectiveSpellLanguages,
  useSpellPrefs,
} from "./spell-prefs.ts";
import type { SpellWorkerRequest, SpellWorkerResponse } from "./spell-worker.ts";

export type SpellLocaleStatusState = "idle" | "loading" | "ready" | "error";

export interface SpellLocaleStatus {
  status: SpellLocaleStatusState;
  error?: string;
  words?: number;
  bytes?: number;
}

export interface SpellManifestEntry {
  bytes: number;
  words?: number;
}

export type SpellManifest = Partial<Record<PlannedLocale, SpellManifestEntry>>;

const SUPPORTED_SET = new Set<string>(SUPPORTED_SPELL_LOCALES);
const BOUNDARY_RE = /[ ,.;:!?)]/;

export function resolveSpellBaseUrl(
  rawBase: string | undefined,
  loc?: { href?: string; origin?: string } | null,
): string {
  const base = rawBase || "./";
  const anchor = base.startsWith(".")
    ? loc?.origin && loc.origin !== "null"
      ? `${loc.origin}/`
      : loc?.href || "http://localhost/"
    : loc?.href || (loc?.origin && loc.origin !== "null" ? `${loc.origin}/` : "http://localhost/");
  const href = new URL(base, anchor).href;
  return href.endsWith("/") ? href : `${href}/`;
}

function computeBaseUrl(): string {
  return resolveSpellBaseUrl(
    import.meta.env.BASE_URL,
    typeof globalThis.location !== "undefined" ? globalThis.location : null,
  );
}

// ---------------------------------------------------------------- Status store

let statusSnapshot: Record<string, SpellLocaleStatus> = {};
const statusListeners = new Set<() => void>();

function updateStatus(locale: string, next: SpellLocaleStatus): void {
  const prev = statusSnapshot[locale];
  if (
    prev &&
    prev.status === next.status &&
    prev.error === next.error &&
    prev.words === next.words &&
    prev.bytes === next.bytes
  ) {
    return;
  }
  statusSnapshot = { ...statusSnapshot, [locale]: next };
  for (const fn of statusListeners) fn();
}

function subscribeStatuses(cb: () => void): () => void {
  statusListeners.add(cb);
  return () => {
    statusListeners.delete(cb);
  };
}

function getStatusSnapshot(): Record<string, SpellLocaleStatus> {
  return statusSnapshot;
}

export function useSpellStatuses(): Record<string, SpellLocaleStatus> {
  return useSyncExternalStore(subscribeStatuses, getStatusSnapshot, getStatusSnapshot);
}

// ---------------------------------------------------------------- Manifest store

let manifestSnapshot: SpellManifest = {};
let manifestFetched = false;
const manifestListeners = new Set<() => void>();

function parseManifestEntry(raw: unknown): SpellManifestEntry | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return { bytes: raw };
  }
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const rawBytes = obj.bytes ?? obj.gzipBytes ?? obj.compressedBytes ?? obj.size;
  if (typeof rawBytes !== "number" || !Number.isFinite(rawBytes) || rawBytes <= 0) return null;
  const rawWords = obj.words ?? obj.wordCount ?? obj.count;
  const words = typeof rawWords === "number" && Number.isFinite(rawWords) ? rawWords : undefined;
  return words !== undefined ? { bytes: rawBytes, words } : { bytes: rawBytes };
}

function parseManifest(raw: unknown): SpellManifest {
  const out: SpellManifest = {};
  if (!raw || typeof raw !== "object") return out;
  const obj = raw as Record<string, unknown>;
  const container = obj.dicts ?? obj.locales ?? obj.packs ?? obj.files ?? raw;

  if (Array.isArray(container)) {
    for (const item of container) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const id = rec.locale ?? rec.id ?? rec.lang;
      if (typeof id !== "string" || !SUPPORTED_SET.has(id)) continue;
      const entry = parseManifestEntry(rec);
      if (entry) out[id as PlannedLocale] = entry;
    }
    return out;
  }

  if (container && typeof container === "object") {
    for (const [key, value] of Object.entries(container as Record<string, unknown>)) {
      if (!SUPPORTED_SET.has(key)) continue;
      const entry = parseManifestEntry(value);
      if (entry) out[key as PlannedLocale] = entry;
    }
  }
  return out;
}

function loadManifestOnce(): void {
  if (manifestFetched || typeof fetch !== "function") return;
  manifestFetched = true;
  const url = new URL("dicts/v1/manifest.json", computeBaseUrl()).href;
  void fetch(url)
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data) return;
      const parsed = parseManifest(data);
      if (Object.keys(parsed).length > 0) {
        manifestSnapshot = parsed;
        for (const fn of manifestListeners) fn();
      }
    })
    .catch(() => {
      // Allow retry later if offline on initial visit.
      manifestFetched = false;
    });
}

function subscribeManifest(cb: () => void): () => void {
  manifestListeners.add(cb);
  return () => {
    manifestListeners.delete(cb);
  };
}

function getManifestSnapshot(): SpellManifest {
  return manifestSnapshot;
}

export function useSpellManifest(): SpellManifest {
  useEffect(() => {
    loadManifestOnce();
  }, []);
  return useSyncExternalStore(subscribeManifest, getManifestSnapshot, getManifestSnapshot);
}

// ---------------------------------------------------------------- Lazy Web Worker

let worker: Worker | null = null;
let nextQueryId = 1;
let lastSyncKey = "";
const pendingQueries = new Map<number, (result: ComposerCorrection | null) => void>();

function ensureWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  if (worker) return worker;
  try {
    const w = new Worker(new URL("./spell-worker.ts", import.meta.url), { type: "module" });
    w.addEventListener("message", (event: MessageEvent<SpellWorkerResponse>) => {
      const msg = event.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "status") {
        updateStatus(msg.locale, {
          status: msg.status,
          error: msg.error,
          words: msg.words,
          bytes: msg.bytes,
        });
        return;
      }
      if (msg.type === "result") {
        const resolve = pendingQueries.get(msg.id);
        if (resolve) {
          pendingQueries.delete(msg.id);
          resolve(msg.correction);
        }
      }
    });
    w.addEventListener("error", (event) => {
      const message = event.message || "Spell worker failed";
      for (const [id, resolve] of pendingQueries) {
        pendingQueries.delete(id);
        resolve(null);
      }
      for (const [locale, st] of Object.entries(statusSnapshot)) {
        if (st.status === "loading") {
          updateStatus(locale, { status: "error", error: message });
        }
      }
      w.terminate();
      worker = null;
      lastSyncKey = "";
    });
    worker = w;
    return w;
  } catch {
    return null;
  }
}

function sanitizeLocales(locales: readonly PlannedLocale[]): PlannedLocale[] {
  const out: PlannedLocale[] = [];
  const seen = new Set<PlannedLocale>();
  for (const id of locales) {
    if (!SUPPORTED_SET.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** Lazily spins up the spell Worker and syncs the requested `.dict` packs. */
export function preloadSpellLanguages(locales: readonly PlannedLocale[]): void {
  const clean = sanitizeLocales(locales);
  if (clean.length === 0) return;
  const w = ensureWorker();
  if (!w) return;
  const key = clean.join(",");
  const needsSync =
    key !== lastSyncKey ||
    clean.some((l) => {
      const s = statusSnapshot[l]?.status;
      return !s || s === "idle";
    });
  if (!needsSync) return;
  lastSyncKey = key;
  const msg: SpellWorkerRequest = {
    type: "sync",
    locales: clean,
    baseUrl: computeBaseUrl(),
  };
  w.postMessage(msg);
}

/** Clears cached failure state for `locale` and re-fetches its `.dict` pack. */
export function retrySpellLanguage(locale: PlannedLocale): void {
  if (!SUPPORTED_SET.has(locale)) return;
  const w = ensureWorker();
  if (!w) return;
  updateStatus(locale, { status: "loading" });
  const msg: SpellWorkerRequest = {
    type: "retry",
    locale,
    baseUrl: computeBaseUrl(),
  };
  w.postMessage(msg);
}

export interface SpellQueryParams {
  text: string;
  caret: number;
  languages: readonly PlannedLocale[];
  accents: boolean;
  typos: boolean;
  dismissed?: ReadonlySet<string>;
  ignored?: readonly string[];
}

function syncFallbackQuery(params: SpellQueryParams): ComposerCorrection | null {
  const { text, caret, languages, accents, typos, dismissed, ignored } = params;
  if (!accents && !typos) return null;
  const hasPt = languages.includes("pt-BR");
  const hasEn = languages.includes("en");
  if (!hasPt && !hasEn) return null;

  const skip = new Set<string>(dismissed ?? []);
  if (ignored) {
    for (const w of ignored) skip.add(w);
  }
  const hit = findComposerCorrection(text, caret, skip);
  if (!hit) return null;
  if (hit.lang === "pt" && !hasPt) return null;
  if (hit.lang === "en" && !hasEn) return null;
  if (hit.kind === "diacritic" && !accents) return null;
  if ((hit.kind === "typo" || hit.kind === "contraction") && !typos) return null;
  return { ...hit, lang: hit.lang === "pt" ? "pt-BR" : "en" };
}

/** Queries the spell Worker (with instant sync fallback only when `Worker` is unavailable). */
export function querySpellCorrection(params: SpellQueryParams): Promise<ComposerCorrection | null> {
  if (!params.text || params.caret <= 0 || (!params.accents && !params.typos)) {
    return Promise.resolve(null);
  }
  const clean = sanitizeLocales(params.languages);
  if (clean.length === 0) return Promise.resolve(null);

  if (typeof Worker === "undefined") {
    return Promise.resolve(syncFallbackQuery({ ...params, languages: clean }));
  }

  const w = ensureWorker();
  if (!w) return Promise.resolve(null);

  const id = nextQueryId++;
  return new Promise<ComposerCorrection | null>((resolve) => {
    pendingQueries.set(id, resolve);
    const msg: SpellWorkerRequest = {
      type: "query",
      id,
      text: params.text,
      caret: params.caret,
      languages: clean,
      accents: params.accents,
      typos: params.typos,
      dismissed: params.dismissed ? [...params.dismissed] : [],
      ignored: params.ignored ? [...params.ignored] : [],
    };
    w.postMessage(msg);
  });
}

function isCorrectionStillAligned(
  correction: ComposerCorrection,
  text: string,
  caret: number,
  dismissed?: ReadonlySet<string>,
): boolean {
  if (correction.start < 0 || correction.end > text.length || correction.start >= correction.end) {
    return false;
  }
  if (text.slice(correction.start, correction.end) !== correction.original) return false;
  if (dismissed?.has(correction.original.toLowerCase())) return false;
  // Drop immediately if the user kept typing letters past the original span.
  if (correction.end < text.length && WORD_CHAR_RE.test(text[correction.end])) return false;
  if (correction.start > 0 && WORD_CHAR_RE.test(text[correction.start - 1])) return false;
  if (caret < correction.start || caret > correction.end + 1) return false;
  if (caret === correction.end + 1 && !BOUNDARY_RE.test(text[correction.end] ?? "")) return false;
  return true;
}

/**
 * Reactive composer spellcheck hook backed by the lazy offline Web Worker.
 * Fires immediately (0ms) on word boundaries and debounces mid-word edits (60ms),
 * discarding stale replies via a monotonic request id.
 */
export function useComposerSpellcheck({
  text,
  caret,
  active,
  dismissed,
}: {
  text: string;
  caret: number;
  active: boolean;
  dismissed?: ReadonlySet<string>;
}): ComposerCorrection | null {
  const prefs = useSpellPrefs();
  const { locale } = useI18n();
  const statuses = useSpellStatuses();

  const effectiveLangs = useMemo(
    () => effectiveSpellLanguages(prefs, locale),
    [prefs, locale],
  );
  const langsKey = effectiveLangs.join(",");
  const readySig = effectiveLangs
    .map((l) => (statuses[l]?.status === "ready" ? "1" : "0"))
    .join("");
  const ignoredKey = prefs.ignored.join("\0");

  const [rawCorrection, setRawCorrection] = useState<ComposerCorrection | null>(null);
  const reqIdRef = useRef(0);

  const enabled = active && prefs.enabled && (prefs.accents || prefs.typos);

  useEffect(() => {
    if (!enabled) return;
    preloadSpellLanguages(effectiveLangs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, langsKey]);

  useEffect(() => {
    const reqId = ++reqIdRef.current;
    if (!enabled || !text || caret <= 0) {
      setRawCorrection((prev) => (prev ? null : prev));
      return;
    }

    if (typeof Worker === "undefined") {
      const hit = syncFallbackQuery({
        text,
        caret,
        languages: effectiveLangs,
        accents: prefs.accents,
        typos: prefs.typos,
        dismissed,
        ignored: prefs.ignored,
      });
      setRawCorrection(hit);
      return;
    }

    const isBoundary = caret > 0 && caret <= text.length && BOUNDARY_RE.test(text[caret - 1]);
    const delay = isBoundary ? 0 : 60;

    const run = () => {
      void querySpellCorrection({
        text,
        caret,
        languages: effectiveLangs,
        accents: prefs.accents,
        typos: prefs.typos,
        dismissed,
        ignored: prefs.ignored,
      }).then((hit) => {
        if (reqIdRef.current !== reqId) return;
        setRawCorrection(hit);
      });
    };

    if (delay === 0) {
      run();
      return () => {
        reqIdRef.current += 1;
      };
    }
    const timer = window.setTimeout(run, delay);
    return () => {
      window.clearTimeout(timer);
      reqIdRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, text, caret, langsKey, readySig, prefs.accents, prefs.typos, dismissed, ignoredKey]);

  if (!enabled || !rawCorrection) return null;
  if (!isCorrectionStillAligned(rawCorrection, text, caret, dismissed)) return null;
  if (prefs.ignored.includes(rawCorrection.original.toLowerCase())) return null;
  return rawCorrection;
}
