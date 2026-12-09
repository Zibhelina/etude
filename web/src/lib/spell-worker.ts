// Offline Web Worker for lazy-loading, caching, gunzipping, indexing, and
// querying multilingual `.dict` packs off the main UI thread.
import { gunzipSync } from "fflate";
import type { PlannedLocale } from "../../../src/i18n/locales.ts";
import {
  SPELL_LOCALE_MODE,
  SpellEngine,
  parseSpellDict,
  type ComposerCorrection,
} from "./spell-engine.ts";

export type SpellWorkerRequest =
  | { type: "sync"; locales: PlannedLocale[]; baseUrl: string }
  | { type: "retry"; locale: PlannedLocale; baseUrl: string }
  | {
      type: "query";
      id: number;
      text: string;
      caret: number;
      languages: PlannedLocale[];
      accents: boolean;
      typos: boolean;
      dismissed: string[];
      ignored: string[];
    };

export type SpellWorkerResponse =
  | {
      type: "status";
      locale: PlannedLocale;
      status: "loading" | "ready" | "error";
      error?: string;
      words?: number;
      bytes?: number;
    }
  | {
      type: "result";
      id: number;
      correction: ComposerCorrection | null;
    };

interface WorkerScopeLike {
  addEventListener(type: "message", fn: (e: MessageEvent<SpellWorkerRequest>) => void): void;
  postMessage(msg: SpellWorkerResponse): void;
}

const CACHE_NAME = "etude-spell-dicts-v1";
const MAX_LOADED_LOCALES = 6;

const scope = globalThis as unknown as WorkerScopeLike;
const decoder = new TextDecoder("utf-8");
const engine = new SpellEngine();

const inflight = new Map<PlannedLocale, Promise<void>>();
const failed = new Set<PlannedLocale>();
const loadedOrder: PlannedLocale[] = [];
const activeLocales = new Set<PlannedLocale>();
const packMeta = new Map<PlannedLocale, { words: number; bytes: number }>();

function touchOrder(locale: PlannedLocale): void {
  const idx = loadedOrder.indexOf(locale);
  if (idx >= 0) loadedOrder.splice(idx, 1);
  loadedOrder.push(locale);
}

function evictExcess(): void {
  while (engine.loadedCount() > MAX_LOADED_LOCALES) {
    const victimIdx = loadedOrder.findIndex((id) => !activeLocales.has(id));
    if (victimIdx < 0) break;
    const [victim] = loadedOrder.splice(victimIdx, 1);
    engine.unloadLocale(victim);
    packMeta.delete(victim);
  }
}

async function openDictCache(): Promise<Cache | null> {
  try {
    if (typeof caches === "undefined") return null;
    return await caches.open(CACHE_NAME);
  } catch {
    return null;
  }
}

function isValidDictHeader(text: string): boolean {
  return (
    text.startsWith("# etude-dict ") ||
    text.startsWith("[words]") ||
    text.includes("\n[words]")
  );
}

function decodeDictBuffer(buf: ArrayBuffer): string {
  const raw = new Uint8Array(buf);
  const plain =
    raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b
      ? gunzipSync(raw)
      : raw;
  return decoder.decode(plain);
}

function dictUrl(baseUrl: string, locale: PlannedLocale): string {
  const normalizedBase = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  return new URL(`dicts/v1/${encodeURIComponent(locale)}.dict`, normalizedBase).href;
}

function loadLocale(locale: PlannedLocale, baseUrl: string, forceRetry = false): Promise<void> {
  const mode = SPELL_LOCALE_MODE[locale];
  if (!mode || mode === "ime") return Promise.resolve();

  if (!forceRetry && engine.hasLocale(locale)) {
    touchOrder(locale);
    const meta = packMeta.get(locale);
    scope.postMessage({
      type: "status",
      locale,
      status: "ready",
      words: meta?.words,
      bytes: meta?.bytes,
    });
    return Promise.resolve();
  }
  if (!forceRetry && failed.has(locale)) return Promise.resolve();

  const existing = inflight.get(locale);
  if (existing && !forceRetry) return existing;

  failed.delete(locale);
  scope.postMessage({ type: "status", locale, status: "loading" });

  const task = (async () => {
    const url = dictUrl(baseUrl, locale);
    const cache = await openDictCache();

    if (forceRetry && cache) {
      try {
        await cache.delete(url);
      } catch {}
    }

    let buf: ArrayBuffer | null = null;
    let fromCache = false;

    if (cache && !forceRetry) {
      try {
        const cached = await cache.match(url);
        if (cached && cached.ok) {
          buf = await cached.arrayBuffer();
          fromCache = true;
        }
      } catch {
        buf = null;
      }
    }

    if (!buf) {
      const res = await fetch(url, { cache: forceRetry ? "reload" : "default" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      buf = await res.arrayBuffer();
    }

    let text: string;
    try {
      text = decodeDictBuffer(buf);
    } catch (e) {
      if (fromCache && cache) {
        try {
          await cache.delete(url);
        } catch {}
      }
      throw e;
    }

    if (!isValidDictHeader(text)) {
      if (fromCache && cache) {
        try {
          await cache.delete(url);
        } catch {}
      }
      throw new Error("Invalid dictionary format");
    }

    // Store in Cache API only after verifying the payload is a genuine `.dict` pack
    // (guards against SPA HTML fallback responses poisoning offline cache).
    if (!fromCache && cache) {
      try {
        await cache.put(
          url,
          new Response(buf, {
            status: 200,
            headers: { "content-type": "application/octet-stream" },
          }),
        );
      } catch {}
    }

    const pack = parseSpellDict(locale, mode, text);
    engine.loadPack(pack);
    const meta = { words: pack.words.length, bytes: buf.byteLength };
    packMeta.set(locale, meta);
    touchOrder(locale);
    evictExcess();
    scope.postMessage({
      type: "status",
      locale,
      status: "ready",
      words: meta.words,
      bytes: meta.bytes,
    });
  })()
    .catch((err: unknown) => {
      failed.add(locale);
      scope.postMessage({
        type: "status",
        locale,
        status: "error",
        error: err instanceof Error ? err.message : String(err),
      });
    })
    .finally(() => {
      if (inflight.get(locale) === task) inflight.delete(locale);
    });

  inflight.set(locale, task);
  return task;
}

scope.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;

  if (msg.type === "sync") {
    activeLocales.clear();
    for (const locale of msg.locales) {
      const mode = SPELL_LOCALE_MODE[locale];
      if (!mode || mode === "ime") continue;
      activeLocales.add(locale);
      void loadLocale(locale, msg.baseUrl, false);
    }
    evictExcess();
    return;
  }

  if (msg.type === "retry") {
    const mode = SPELL_LOCALE_MODE[msg.locale];
    if (!mode || mode === "ime") return;
    activeLocales.add(msg.locale);
    void loadLocale(msg.locale, msg.baseUrl, true);
    return;
  }

  if (msg.type === "query") {
    const correction = engine.suggest(msg.text, msg.caret, {
      languages: msg.languages,
      accents: msg.accents,
      typos: msg.typos,
      dismissed: msg.dismissed.length ? new Set(msg.dismissed) : undefined,
      ignored: msg.ignored.length ? new Set(msg.ignored) : undefined,
    });
    scope.postMessage({ type: "result", id: msg.id, correction });
  }
});
