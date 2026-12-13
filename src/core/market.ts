// The market: themes, decks and card types people share. It's a public GitHub repository (or any
// folder or URL with the same layout): one JSON file per entry under entries/, plus an index.json
// that CI regenerates. Reading needs no account; publishing opens a pull request with `gh`.
//
//   index.json                         { etude: "market/1", generated, repo, entries: [IndexEntry] }
//   entries/themes/<id>.json           { etudeMarket: 1, kind: "theme", id, name, ..., content: Theme }
//   entries/decks/<id>.json            { ..., kind: "deck", content: pack/1 }
//   entries/types/<id>.json            { ..., kind: "type", content: pack/1 with types (+ example items) }
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { EtudeError, plainLabel, type Etude } from "./engine.ts";
import { BUILTIN_THEMES, THEME_ID, ThemeError, freeThemeId, normalizeTheme, type Theme } from "./themes.ts";
import { ITEM_ID, validateType } from "./types.ts";
import type { CardTypeDef } from "./model.ts";
import { deletedKeys } from "./sync/log.ts";
import { checkPlugin, loadPluginDir, matchesMarketPluginHash, pluginHash, pluginsFor, type PluginPackage } from "./plugins.ts";
import { checkCourse, courseHash, coursesFor, loadCourseSource, type CoursePackage } from "./courses.ts";

export const MARKET_REPO = "Zibhelina/etude-market";
export const DEFAULT_MARKET = { url: `https://raw.githubusercontent.com/${MARKET_REPO}/main`, repo: MARKET_REPO };
export const MARKET_KINDS = ["theme", "deck", "type", "plugin", "course"] as const;
export type MarketKind = (typeof MARKET_KINDS)[number];
/** Largest entry file the app will download or publish. */
export const MAX_ENTRY_BYTES = 32 * 1024 * 1024;
const ENTRY_ID = /^[a-z0-9][a-z0-9-]{1,63}$/;

export interface MarketSettings {
  /** Where the index and entries are read from: a URL or a local folder. */
  url: string;
  /** GitHub repository pull requests go to. */
  repo: string;
}

export interface MarketMeta {
  id: string;
  kind: MarketKind;
  name: string;
  description: string;
  author: string;
  tags: string[];
  version: string;
  updated: string;
}

export interface MarketFile extends MarketMeta {
  etudeMarket: 1;
  content: any;
}

export type MarketSummary =
  | { theme: Theme }
  | { decks: string[]; items: number; cardTypes: Record<string, number>; types: { id: string; name: string }[]; watch: boolean; samples: string[] }
  | { types: { id: string; name: string; description: string; grader: string; fields: string[]; assets?: { files: number; bytes: number } }[]; items: number; samples: string[] }
  | { plugin: { id: string; version: string; permissions: string[]; platforms: string[]; hash: string; files: number } }
  | { course: { id: string; subtitle?: string; version: string; lessons: number; units: string[]; lessonTitles: string[]; language?: string; kit?: string; hash: string } };

/** A one-line label for an item, from its first text-like field. */
function sampleOf(item: any): string {
  const f = item?.fields ?? {};
  for (const k of ["prompt", "front", "question", "note", "text", "letter", "title"]) if (typeof f[k] === "string" && f[k].trim()) return plainLabel(f[k]).slice(0, 90);
  const first = Object.values(f).find((v) => typeof v === "string" && v.trim()) as string | undefined;
  return first ? plainLabel(first).slice(0, 90) : "";
}
/** How many asset files a type carries and their decoded size, for the index. */
function assetSummary(t: any): { assets?: { files: number; bytes: number } } {
  const a = t?.assets;
  if (!a || typeof a !== "object" || !Object.keys(a).length) return {};
  const vals = Object.values(a).filter((v): v is string => typeof v === "string");
  return { assets: { files: vals.length, bytes: vals.reduce((n, b) => n + Buffer.byteLength(b, "base64"), 0) } };
}
const samplesOf = (items: any[]) => [...new Set(items.map(sampleOf).filter(Boolean))].slice(0, 3);

export interface IndexEntry extends MarketMeta {
  path: string;
  bytes: number;
  /** Optional picture of the entry in use, `covers/<kind>s/<id>.<webp|png|jpg>`. */
  cover?: string;
  /** Ordered screenshots and optional silent preview clips, discovered by market index. */
  media?: string[];
  summary: MarketSummary;
}

export interface MarketIndex {
  etude: "market/1";
  generated: string;
  repo: string;
  entries: IndexEntry[];
}

export class MarketError extends EtudeError {}

export const entryPath = (kind: MarketKind, id: string) => `entries/${kind}s/${id}.json`;

const slugify = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

const isRemote = (url: string) => /^https?:\/\//i.test(url);
const localDir = (url: string) => resolve(url.replace(/^file:\/\//, ""));

/**
 * raw.githubusercontent.com caches a branch for five minutes, whatever the query string. For a
 * refresh, ask the GitHub API which commit the branch is on and read that commit instead.
 */
async function pinnedUrl(url: string): Promise<string> {
  const m = /^https:\/\/raw\.githubusercontent\.com\/([\w.-]+)\/([\w.-]+)\/([\w./-]+?)\/?$/.exec(url);
  if (!m) return url;
  try {
    const res = await fetch(`https://api.github.com/repos/${m[1]}/${m[2]}/commits/${m[3]}`, { signal: AbortSignal.timeout(10_000), headers: { Accept: "application/vnd.github.sha" } });
    const sha = res.ok ? (await res.text()).trim() : "";
    return /^[0-9a-f]{40}$/.test(sha) ? `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${sha}` : url;
  } catch {
    return url;
  }
}

/** Reads one file of the market, from a URL or a folder. */
async function readMarketFile(url: string, path: string, opts: { fresh?: boolean } = {}): Promise<{ text: string; bytes: number }> {
  if (!isRemote(url)) {
    const p = join(localDir(url), path);
    if (!existsSync(p)) throw new MarketError(`the market has no ${path}`, 404);
    const buf = readFileSync(p);
    if (buf.length > MAX_ENTRY_BYTES) throw new MarketError(`${path} is larger than ${MAX_ENTRY_BYTES} bytes`);
    return { text: buf.toString("utf8"), bytes: buf.length };
  }
  const full = `${(opts.fresh ? await pinnedUrl(url) : url).replace(/\/+$/, "")}/${path}`;
  let res: Response;
  try {
    res = await fetch(full, { signal: AbortSignal.timeout(20_000), headers: { Accept: "application/json, text/plain" } });
  } catch (e) {
    throw new MarketError(`couldn't reach the market (${(e as Error).message})`, 502);
  }
  if (res.status === 404) throw new MarketError(`the market has no ${path}`, 404);
  if (!res.ok) throw new MarketError(`the market answered ${res.status} for ${path}`, 502);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_ENTRY_BYTES) throw new MarketError(`${path} is larger than ${MAX_ENTRY_BYTES} bytes`);
  return { text: buf.toString("utf8"), bytes: buf.length };
}

function parseJson(text: string, what: string): any {
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new MarketError(`${what} isn't valid JSON: ${(e as Error).message}`);
  }
}

// ------------------------------------------------------------------ validation

/** Problems with an entry file's shape and content (empty when it's fine). Doesn't touch a database. */
export function checkEntry(file: any): string[] {
  const errors: string[] = [];
  if (!file || typeof file !== "object" || Array.isArray(file)) return ["an entry must be a JSON object"];
  if (file.etudeMarket !== 1) errors.push('expected "etudeMarket": 1');
  if (!MARKET_KINDS.includes(file.kind)) errors.push(`kind must be one of ${MARKET_KINDS.join(", ")}`);
  if (typeof file.id !== "string" || !ENTRY_ID.test(file.id)) errors.push("id must be a lowercase slug (a-z, 0-9, -), 2 to 64 characters");
  if (typeof file.name !== "string" || !file.name.trim()) errors.push("name is required");
  else if (file.name.length > 80) errors.push("name is longer than 80 characters");
  if (file.description !== undefined && typeof file.description !== "string") errors.push("description must be text");
  if (typeof file.description === "string" && file.description.length > 2000) errors.push("description is longer than 2000 characters");
  if (typeof file.author !== "string" || !file.author.trim()) errors.push("author is required");
  if (file.tags !== undefined && (!Array.isArray(file.tags) || file.tags.some((t: unknown) => typeof t !== "string" || t.length > 32) || file.tags.length > 12)) errors.push("tags must be a list of at most 12 short words");
  if (file.version !== undefined && typeof file.version !== "string") errors.push("version must be text");
  const c = file.content;
  if (!c || typeof c !== "object" || Array.isArray(c)) {
    errors.push("content is required");
    return errors;
  }
  if (file.kind === "theme") {
    try {
      const { removed } = normalizeTheme(c);
      if (removed.length) errors.push(`theme CSS has remote references that would be removed: ${removed.join(", ")}`);
    } catch (e) {
      errors.push(`theme: ${e instanceof ThemeError ? e.message : String(e)}`);
    }
    if (BUILTIN_THEMES.some((t) => t.id === c.id)) errors.push(`theme id "${c.id}" is a built-in theme; pick another`);
  } else if (file.kind === "deck" || file.kind === "type") {
    if (c.etude !== "pack/1") errors.push('content must be an Etude pack ("etude": "pack/1")');
    if (!Array.isArray(c.items ?? [])) errors.push("content.items must be a list");
    if (!Array.isArray(c.types ?? [])) errors.push("content.types must be a list");
    for (const t of c.types ?? []) {
      const te = validateType(t);
      if (te.length) errors.push(`type ${t?.id ?? "?"}: ${te.join("; ")}`);
    }
    if (file.kind === "deck" && !(c.items ?? []).length) errors.push("a deck needs at least one item");
    if (file.kind === "type" && !(c.types ?? []).length) errors.push("a card type entry needs at least one type in content.types");
  } else if (file.kind === "plugin") {
    const pe = checkPlugin(c);
    if (pe.length) errors.push(...pe.map((x) => `plugin: ${x}`));
    else if (c.manifest.id !== file.id) errors.push(`plugin manifest.id "${c.manifest.id}" must match entry id "${file.id}"`);
    if (c.hash !== undefined && typeof c.hash === "string" && pe.length === 0) {
      const actual = pluginHash(c as PluginPackage);
      if (!matchesMarketPluginHash(actual, c.hash)) errors.push(`plugin hash mismatch (manifest/files changed since hash was computed)`);
    }
  } else if (file.kind === "course") {
    const ce = checkCourse(c);
    if (ce.length) errors.push(...ce.map((x) => `course: ${x}`));
    else if (c.manifest.id !== file.id) errors.push(`course manifest.id "${c.manifest.id}" must match entry id "${file.id}"`);
    if (c.hash !== undefined && typeof c.hash === "string" && ce.length === 0) {
      const actual = courseHash(c as CoursePackage);
      if (c.hash !== actual) errors.push(`course hash mismatch (manifest/html changed since hash was computed)`);
    }
  }
  return errors;
}

export function metaOf(file: MarketFile): MarketMeta {
  return {
    id: file.id,
    kind: file.kind,
    name: file.name.trim(),
    description: (file.description ?? "").trim(),
    author: file.author.trim(),
    tags: (file.tags ?? []).map((t) => t.trim()).filter(Boolean),
    version: file.version || "1",
    updated: file.updated || "",
  };
}

/** What the index says about an entry, so the app can show it without downloading it. */
export function summarize(file: MarketFile): MarketSummary {
  const c = file.content;
  if (file.kind === "theme") return { theme: normalizeTheme(c).theme };
  if (file.kind === "plugin") {
    const pkg = c as PluginPackage;
    return {
      plugin: {
        id: pkg.manifest.id,
        version: pkg.manifest.version,
        permissions: pkg.manifest.permissions,
        platforms: pkg.manifest.platforms,
        hash: pluginHash(pkg),
        files: Object.keys(pkg.files).length,
      },
    };
  }
  if (file.kind === "course") {
    const pkg = c as CoursePackage;
    return {
      course: {
        id: pkg.manifest.id,
        ...(pkg.manifest.subtitle ? { subtitle: pkg.manifest.subtitle } : {}),
        version: pkg.manifest.version,
        lessons: pkg.manifest.lessons?.length ?? 0,
        units: pkg.manifest.units ?? [],
        lessonTitles: (pkg.manifest.lessons ?? []).slice(0, 12).map((l) => l.title),
        ...(pkg.manifest.language ? { language: pkg.manifest.language } : {}),
        ...(pkg.manifest.kit ? { kit: pkg.manifest.kit } : {}),
        hash: courseHash(pkg),
      },
    };
  }
  const items: any[] = c.items ?? [];
  const types: any[] = c.types ?? [];
  if (file.kind === "type") {
    return {
      types: types.map((t) => ({ id: t.id, name: t.name, description: t.description ?? "", grader: t.grader?.kind ?? "self", fields: (t.fields ?? []).map((f: any) => f.name), ...assetSummary(t) })),
      items: items.length,
      samples: samplesOf(items),
    };
  }
  const cardTypes: Record<string, number> = {};
  for (const it of items) cardTypes[it.type] = (cardTypes[it.type] ?? 0) + 1;
  const decks = [...new Set([...(c.decks ?? []).map((d: any) => d.name), ...items.map((i) => i.deck)])].filter(Boolean).sort();
  const watch = (c.presets ?? []).some((p: any) => p?.config?.mode === "watch") || (c.decks ?? []).some((d: any) => d?.config?.mode === "watch");
  return { decks, items: items.length, cardTypes, types: types.map((t) => ({ id: t.id, name: t.name })), watch, samples: samplesOf(items) };
}

// ------------------------------------------------------------------ reading

export function marketSettings(e: Etude): MarketSettings {
  const s = (e.settings() as any).market ?? {};
  return { url: s.url || DEFAULT_MARKET.url, repo: s.repo || DEFAULT_MARKET.repo };
}

const indexCache = new Map<string, { at: number; index: MarketIndex }>();

const COVER_EXT = ["webp", "png", "jpg"] as const;
export const MAX_COVER_BYTES = 600 * 1024;
const COVER_TYPE: Record<string, string> = { webp: "image/webp", png: "image/png", jpg: "image/jpeg" };

/** Only catalog-owned image/video paths can be served. No external URLs or traversal. */
export const MARKET_MEDIA_PATH = /^media\/(themes|decks|types|plugins|courses|paid)\/[a-z0-9-]+\/[a-z0-9-]+\.(webp|png|jpg|mp4|webm)$/;
export const MAX_MEDIA_BYTES = 12 * 1024 * 1024;
/**
 * Screens for a paid deck. Its pack lives on the sync server, but its gallery sits in the public catalog under
 * `media/paid/<slug>/`, listed in order by that folder's `list.json` (an array of file names). A catalog without
 * one gives an empty list.
 */
const paidMediaCache = new Map<string, { at: number; media: string[] }>();
const paidMediaInflight = new Map<string, Promise<string[]>>();
const PAID_MEDIA_TTL_MS = 10 * 60_000;

export async function fetchPaidMedia(url: string, slug: string): Promise<string[]> {
  if (!ENTRY_ID.test(slug)) return [];
  const key = `${url}#${slug}`;
  const hit = paidMediaCache.get(key);
  if (hit && Date.now() - hit.at < PAID_MEDIA_TTL_MS) return hit.media;
  const pending = paidMediaInflight.get(key);
  if (pending) return pending;
  const p = (async () => {
    let media: string[] = [];
    try {
      const { text } = await readMarketFile(url, `media/paid/${slug}/list.json`);
      const list = JSON.parse(text);
      if (Array.isArray(list)) media = list.filter((f) => typeof f === "string").map((f) => `media/paid/${slug}/${f}`).filter((p) => MARKET_MEDIA_PATH.test(p)).slice(0, 24);
    } catch {
      media = [];
    }
    paidMediaCache.set(key, { at: Date.now(), media });
    return media;
  })().finally(() => paidMediaInflight.delete(key));
  paidMediaInflight.set(key, p);
  return p;
}

// Bounded in-memory LRU cache + inflight deduplication for remote Market covers & showcase media (up to 64 MB, 30 min).
const ASSET_CACHE_MAX_BYTES = 64 * 1024 * 1024;
const ASSET_CACHE_TTL_MS = 30 * 60_000;
const assetCache = new Map<string, { at: number; body: Buffer; type: string }>();
const assetInflight = new Map<string, Promise<{ body: Buffer; type: string }>>();
let assetCacheBytes = 0;

function readAssetCache(key: string): { body: Buffer; type: string } | null {
  const hit = assetCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > ASSET_CACHE_TTL_MS) {
    assetCache.delete(key);
    assetCacheBytes -= hit.body.length;
    return null;
  }
  // Refresh LRU order.
  assetCache.delete(key);
  assetCache.set(key, hit);
  return { body: hit.body, type: hit.type };
}

function writeAssetCache(key: string, val: { body: Buffer; type: string }) {
  if (val.body.length > ASSET_CACHE_MAX_BYTES / 4) return;
  const prev = assetCache.get(key);
  if (prev) {
    assetCache.delete(key);
    assetCacheBytes -= prev.body.length;
  }
  assetCache.set(key, { at: Date.now(), ...val });
  assetCacheBytes += val.body.length;
  for (const [k, v] of assetCache) {
    if (assetCacheBytes <= ASSET_CACHE_MAX_BYTES) break;
    assetCache.delete(k);
    assetCacheBytes -= v.body.length;
  }
}

async function fetchRemoteAssetCached(cacheKey: string, load: () => Promise<{ body: Buffer; type: string }>): Promise<{ body: Buffer; type: string }> {
  const hit = readAssetCache(cacheKey);
  if (hit) return hit;
  const pending = assetInflight.get(cacheKey);
  if (pending) return pending;
  const p = load()
    .then((val) => {
      writeAssetCache(cacheKey, val);
      return val;
    })
    .finally(() => assetInflight.delete(cacheKey));
  assetInflight.set(cacheKey, p);
  return p;
}

export async function fetchMarketMedia(url: string, path: string): Promise<{ body: Buffer; type: string }> {
  const m = MARKET_MEDIA_PATH.exec(path);
  if (!m) throw new MarketError(`unexpected media path ${path}`);
  const type = ({ ...COVER_TYPE, mp4: "video/mp4", webm: "video/webm" } as Record<string, string>)[m[2]];
  if (!isRemote(url)) {
    const p = join(localDir(url), path);
    if (!existsSync(p)) throw new MarketError(`the market has no ${path}`, 404);
    const body = readFileSync(p);
    if (body.length > MAX_MEDIA_BYTES) throw new MarketError("media is too large");
    return { body, type };
  }
  const full = `${url.replace(/\/+$/, "")}/${path}`;
  return fetchRemoteAssetCached(`media:${full}`, async () => {
    const res = await fetch(full, { signal: AbortSignal.timeout(20_000) }).catch((e) => {
      throw new MarketError(`couldn't reach the market (${(e as Error).message})`, 502);
    });
    if (!res.ok) throw new MarketError(`the market answered ${res.status} for ${path}`, res.status === 404 ? 404 : 502);
    if (Number(res.headers.get("content-length")) > MAX_MEDIA_BYTES) throw new MarketError("media is too large");
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length > MAX_MEDIA_BYTES) throw new MarketError("media is too large");
    return { body, type };
  });
}

/** An entry's cover image, as bytes and a content type. */
export async function fetchCover(url: string, cover: string, revision = ""): Promise<{ body: Buffer; type: string }> {
  const m = /^covers\/(themes|decks|types|plugins|courses)\/[a-z0-9-]+\.(webp|png|jpg)$/.exec(cover);
  if (!m) throw new MarketError(`unexpected cover path ${cover}`);
  const type = COVER_TYPE[m[2]];
  if (!isRemote(url)) {
    const p = join(localDir(url), cover);
    if (!existsSync(p)) throw new MarketError(`the market has no ${cover}`, 404);
    const body = readFileSync(p);
    if (body.length > MAX_COVER_BYTES) throw new MarketError(`${cover} is larger than ${MAX_COVER_BYTES} bytes`);
    return { body, type };
  }
  const full = `${url.replace(/\/+$/, "")}/${cover}`;
  return fetchRemoteAssetCached(`cover:${JSON.stringify([full, revision])}`, async () => {
    const res = await fetch(full, { signal: AbortSignal.timeout(20_000) }).catch((e) => {
      throw new MarketError(`couldn't reach the market (${(e as Error).message})`, 502);
    });
    if (!res.ok) throw new MarketError(`the market answered ${res.status} for ${cover}`, res.status === 404 ? 404 : 502);
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length > MAX_COVER_BYTES) throw new MarketError(`${cover} is larger than ${MAX_COVER_BYTES} bytes`);
    return { body, type };
  });
}

// ------------------------------------------------------------------ coming soon
//
//   coming-soon.json                    { etude: "coming-soon/1", entries: [ComingSoonEntry] }
//   covers/coming-soon/<id>.<webp|png|jpg>
//   media/coming-soon/<id>/<name>.<webp|png|jpg|mp4|webm>
//
// Decks the catalog's owners are still making: a name, a description and pictures, nothing to install. The file is
// written by hand (CI never touches it) and is optional, so older catalogs and local folders without it show nothing.

export interface ComingSoonFact {
  label: string;
  value: string;
}

export interface ComingSoonEntry {
  id: string;
  kind: "deck";
  name: string;
  /** One line for the tile. */
  tagline: string;
  description: string;
  tags: string[];
  /** Facts for the detail page's numbers row, like { value: "1,026", label: "Kanji" }. */
  facts: ComingSoonFact[];
  /** What's inside, as short names (subdecks, puzzle kinds). */
  parts: string[];
  cover?: string;
  media: string[];
}

export const COMING_SOON_FILE = "coming-soon.json";
export const COMING_SOON_COVER = /^covers\/coming-soon\/([a-z0-9][a-z0-9-]{1,63})\.(webp|png|jpg)$/;
export const COMING_SOON_MEDIA = /^media\/coming-soon\/([a-z0-9][a-z0-9-]{1,63})\/[a-z0-9-]+\.(webp|png|jpg|mp4|webm)$/;
const MAX_COMING_SOON = 24;
const shortText = (v: unknown, max: number) => typeof v === "string" && !!v.trim() && v.length <= max;

/** Reads a coming-soon.json body. Bad entries are dropped with a reason; the rest stay usable. */
export function parseComingSoon(raw: unknown): { entries: ComingSoonEntry[]; problems: string[] } {
  const problems: string[] = [];
  const file = raw as any;
  if (!file || typeof file !== "object" || Array.isArray(file) || file.etude !== "coming-soon/1" || !Array.isArray(file.entries)) {
    return { entries: [], problems: ['coming-soon.json must be { "etude": "coming-soon/1", "entries": [...] }'] };
  }
  const entries: ComingSoonEntry[] = [];
  const seen = new Set<string>();
  for (const [i, x] of (file.entries as any[]).entries()) {
    const where = `entry ${i + 1}${typeof x?.id === "string" ? ` (${x.id})` : ""}`;
    const errors: string[] = [];
    if (!x || typeof x !== "object" || Array.isArray(x)) {
      problems.push(`${where}: must be an object`);
      continue;
    }
    if (typeof x.id !== "string" || !ENTRY_ID.test(x.id)) errors.push("id must be a lowercase slug (a-z, 0-9, -), 2 to 64 characters");
    else if (seen.has(x.id)) errors.push("id is used twice");
    if ((x.kind ?? "deck") !== "deck") errors.push('kind must be "deck"');
    if (!shortText(x.name, 80)) errors.push("name is required, at most 80 characters");
    if (x.tagline !== undefined && !shortText(x.tagline, 140)) errors.push("tagline must be text, at most 140 characters");
    if (x.description !== undefined && (typeof x.description !== "string" || x.description.length > 2000)) errors.push("description must be text, at most 2000 characters");
    if (x.tags !== undefined && (!Array.isArray(x.tags) || x.tags.length > 12 || x.tags.some((t: unknown) => !shortText(t, 32)))) errors.push("tags must be a list of at most 12 short words");
    if (x.facts !== undefined && (!Array.isArray(x.facts) || x.facts.length > 6 || x.facts.some((f: any) => !shortText(f?.label, 24) || !shortText(f?.value, 24)))) errors.push("facts must be at most 6 { label, value } pairs of short text");
    if (x.parts !== undefined && (!Array.isArray(x.parts) || x.parts.length > 30 || x.parts.some((p: unknown) => !shortText(p, 48)))) errors.push("parts must be a list of at most 30 short names");
    // Pictures must sit in this entry's own folders: nothing else in the catalog, no URLs, no way up.
    const cover = COMING_SOON_COVER.exec(typeof x.cover === "string" ? x.cover : "");
    if (x.cover !== undefined && cover?.[1] !== x.id) errors.push(`cover must be covers/coming-soon/${x.id}.webp (or .png, .jpg)`);
    const media: string[] = x.media === undefined ? [] : Array.isArray(x.media) ? x.media : [null];
    if (media.length > 12 || media.some((p) => typeof p !== "string" || COMING_SOON_MEDIA.exec(p)?.[1] !== x.id)) errors.push(`media must be at most 12 files under media/coming-soon/${x.id}/ with lowercase slug names`);
    if (errors.length) {
      problems.push(`${where}: ${errors.join("; ")}`);
      continue;
    }
    if (entries.length >= MAX_COMING_SOON) {
      problems.push(`more than ${MAX_COMING_SOON} entries; the rest are ignored`);
      break;
    }
    seen.add(x.id);
    entries.push({
      id: x.id,
      kind: "deck",
      name: x.name.trim(),
      tagline: (x.tagline ?? "").trim(),
      description: (x.description ?? "").trim(),
      tags: (x.tags ?? []).map((t: string) => t.trim()),
      facts: (x.facts ?? []).map((f: any) => ({ label: f.label.trim(), value: f.value.trim() })),
      parts: (x.parts ?? []).map((p: string) => p.trim()),
      ...(x.cover ? { cover: x.cover } : {}),
      media,
    });
  }
  return { entries, problems };
}

const soonCache = new Map<string, { at: number; entries: ComingSoonEntry[]; problems: string[] }>();

/**
 * The catalog's coming-soon list, cached like the index. A catalog without the file has an empty list, and so does
 * one that can't be read: the rest of the Market never fails because of it. `problems` says what was dropped.
 */
export async function fetchComingSoon(url: string, opts: { refresh?: boolean } = {}): Promise<{ entries: ComingSoonEntry[]; problems: string[] }> {
  const hit = soonCache.get(url);
  if (hit && !opts.refresh && Date.now() - hit.at < 60_000) return { entries: hit.entries, problems: hit.problems };
  let out: { entries: ComingSoonEntry[]; problems: string[] };
  try {
    const { text, bytes } = await readMarketFile(url, COMING_SOON_FILE, { fresh: opts.refresh });
    out = bytes > 256 * 1024 ? { entries: [], problems: [`${COMING_SOON_FILE} is larger than 256 KB`] } : parseComingSoon(parseJson(text, COMING_SOON_FILE));
  } catch (e) {
    out = { entries: [], problems: e instanceof MarketError && e.status === 404 ? [] : [(e as Error).message] };
  }
  soonCache.set(url, { at: Date.now(), ...out });
  return out;
}

/** A coming-soon entry's cover or one of its previews, as bytes and a content type. */
export async function fetchComingSoonAsset(url: string, path: string): Promise<{ body: Buffer; type: string }> {
  const m = COMING_SOON_COVER.exec(path) ?? COMING_SOON_MEDIA.exec(path);
  if (!m) throw new MarketError(`unexpected coming-soon path ${path}`);
  const max = COMING_SOON_COVER.test(path) ? MAX_COVER_BYTES : MAX_MEDIA_BYTES;
  let body: Buffer;
  if (!isRemote(url)) {
    const p = join(localDir(url), path);
    if (!existsSync(p)) throw new MarketError(`the market has no ${path}`, 404);
    body = readFileSync(p);
  } else {
    const res = await fetch(`${url.replace(/\/+$/, "")}/${path}`, { signal: AbortSignal.timeout(20_000) }).catch((e) => {
      throw new MarketError(`couldn't reach the market (${(e as Error).message})`, 502);
    });
    if (!res.ok) throw new MarketError(`the market answered ${res.status} for ${path}`, res.status === 404 ? 404 : 502);
    if (Number(res.headers.get("content-length")) > max) throw new MarketError(`${path} is too large`);
    body = Buffer.from(await res.arrayBuffer());
  }
  if (body.length > max) throw new MarketError(`${path} is too large`);
  return { body, type: ({ ...COVER_TYPE, mp4: "video/mp4", webm: "video/webm" } as Record<string, string>)[m[2]] };
}

export async function fetchIndex(url: string, opts: { refresh?: boolean } = {}): Promise<MarketIndex> {
  const hit = indexCache.get(url);
  if (hit && !opts.refresh && Date.now() - hit.at < 60_000) return hit.index;
  const { text } = await readMarketFile(url, "index.json", { fresh: opts.refresh });
  const index = parseJson(text, "index.json");
  if (index?.etude !== "market/1" || !Array.isArray(index.entries)) throw new MarketError("index.json isn't an Etude market index");
  indexCache.set(url, { at: Date.now(), index });
  return index;
}

export async function fetchEntry(url: string, entry: Pick<IndexEntry, "kind" | "id" | "path">): Promise<MarketFile> {
  const path = entry.path || entryPath(entry.kind, entry.id);
  if (!/^entries\/(themes|decks|types|plugins|courses)\/[a-z0-9-]+\.json$/.test(path)) throw new MarketError(`unexpected entry path ${path}`);
  const { text } = await readMarketFile(url, path);
  const file = parseJson(text, path);
  const errors = checkEntry(file);
  if (errors.length) throw new MarketError(`${path} is invalid: ${errors.join("; ")}`);
  if (file.id !== entry.id || file.kind !== entry.kind) throw new MarketError(`${path} says it is ${file.kind} "${file.id}", the index says ${entry.kind} "${entry.id}"`);
  return file as MarketFile;
}

// ------------------------------------------------------------------ installed state

export interface InstalledEntry {
  kind: MarketKind;
  name: string;
  version: string;
  updated: string;
  at: string;
  /** What it put in the collection: theme id, top-level deck names, or type ids. */
  ids: string[];
  /** Paid decks: the listing they were bought as, and the item and card type ids the pack put in the collection. */
  listing?: string;
  items?: string[];
  types?: string[];
  /** Paid decks that 3.1.2 to 3.2.0 locked after a refund or dispute: when, why, and the cards it suspended (to restore them). Newer versions take the deck out instead (`removeInstalledDeck`). */
  locked?: { at: string; reason: string; cards: number[] };
  /** Pack items installed under another id because Sync had deleted theirs (pack id → id here). See `packItemIds`. */
  remap?: Record<string, string>;
}

export function installedEntries(e: Etude): Record<string, InstalledEntry> {
  return e.db.setting<{ installed?: Record<string, InstalledEntry> }>("market", {}).installed ?? {};
}

function recordInstall(e: Etude, id: string, rec: InstalledEntry) {
  const cur = e.db.setting<{ installed?: Record<string, InstalledEntry> }>("market", {});
  e.db.setSetting("market", { ...cur, installed: { ...(cur.installed ?? {}), [id]: rec } });
}

/** Merges fields into an installed entry's record (`undefined` removes one). */
export function patchInstall(e: Etude, id: string, patch: Partial<InstalledEntry>) {
  const cur = e.db.setting<{ installed?: Record<string, InstalledEntry> }>("market", {});
  const rec = cur.installed?.[id];
  if (!rec) return;
  const next: any = { ...rec, ...patch };
  for (const k of Object.keys(patch)) if ((patch as any)[k] === undefined) delete next[k];
  e.db.setSetting("market", { ...cur, installed: { ...(cur.installed ?? {}), [id]: next } });
}

export function forgetInstall(e: Etude, id: string): boolean {
  const cur = e.db.setting<{ installed?: Record<string, InstalledEntry> }>("market", {});
  if (!cur.installed?.[id]) return false;
  const { [id]: _gone, ...rest } = cur.installed;
  e.db.setSetting("market", { ...cur, installed: rest });
  return true;
}

/** The items an installed deck put here: the ones its record lists, or for records that don't list them, those in the decks it made. */
export function installedItems(e: Etude, rec: InstalledEntry): string[] {
  if (rec.items) return rec.items;
  return (rec.ids ?? []).flatMap((n) => e.db.all("SELECT i.id FROM items i JOIN decks d ON d.id = i.deck_id WHERE d.name = ? OR d.name LIKE ? ESCAPE '\\'", n, n.replace(/[\\%_]/g, "\\$&") + "::%").map((r) => r.id as string));
}

/**
 * Takes a bought deck out of this collection, as after a refund or dispute: its items with their cards and history,
 * the card types it brought that nothing else uses (with their assets), the media files only its items named, the
 * decks it left empty, and its install record, so the Market offers it again. Buying it again installs it afresh
 * (under fresh ids where Sync deleted these). Sync carries the items, types and decks away from other devices too;
 * it doesn't delete media files, so a synced device may get those back, named by nothing.
 */
export function removeInstalledDeck(e: Etude, id: string): { items: number; types: number; media: number } | null {
  const rec = installedEntries(e)[id];
  if (!rec) return null;
  const items = installedItems(e, rec).filter((i) => e.db.get("SELECT 1 FROM items WHERE id = ?", i));
  const files = new Set<string>();
  for (const i of items) for (const m of String(e.db.get("SELECT fields FROM items WHERE id = ?", i)?.fields ?? "").matchAll(/\/media\/(files\/[0-9a-f]{64}\.[a-z0-9]+)/g)) files.add(m[1]);
  e.deleteItems(items);
  let types = 0;
  for (const t of rec.types ?? []) {
    if (!e.db.get("SELECT 1 FROM types WHERE id = ? AND NOT builtin", t) || e.typeUsage(t).items) continue;
    e.deleteType(t);
    types++;
  }
  let media = 0;
  for (const f of files) {
    if (e.db.get("SELECT 1 FROM items WHERE instr(fields, ?) > 0", `/media/${f}`)) continue;
    const path = join(e.mediaDir, f);
    if (!existsSync(path)) continue;
    rmSync(path, { force: true });
    media++;
  }
  for (const deck of rec.ids ?? []) {
    try {
      if (!e.deckUsage(deck).items) e.deleteDeck(deck);
    } catch {
      // Already gone, or holds something of the person's: it stays.
    }
  }
  forgetInstall(e, id);
  return { items: items.length, types, media };
}

/** "installed", "update" (the market has a newer version), or null (also when Sync deleted the deck: see `installGone`). */
export function installState(e: Etude, entry: MarketMeta, installed = installedEntries(e)): "installed" | "update" | null {
  const rec = installed[entry.id];
  if (!rec || rec.kind !== entry.kind || installGone(e, rec)) return null;
  return rec.version !== entry.version || (entry.updated && rec.updated !== entry.updated) ? "update" : "installed";
}

/** An id through a map, reading only the map's own keys (an item may be called "constructor"). */
const mapped = (map: Record<string, string> | undefined, id: string) => (map && Object.hasOwn(map, id) ? map[id] : id);

/**
 * Whether a synced collection has none of an installed deck's items left: deleted here or on another device, they can't
 * come back under the same ids. The Market then offers the deck again, and installing it gives the items fresh ids.
 * Always false without Sync, where a deck you deleted still reads as installed.
 */
export function installGone(e: Etude, rec: InstalledEntry): boolean {
  if (rec.kind === "course") {
    const id = rec.ids?.[0];
    return !!id && !coursesFor(e).get(id);
  }
  if (rec.kind !== "deck") return false;
  const dead = deletedKeys(e.db, "items");
  if (!dead) return false;
  const live = (id: string) => !dead(id) && !!e.db.get("SELECT 1 FROM items WHERE id = ?", id);
  if (Array.isArray(rec.items) && rec.items.length) return !rec.items.some((id) => live(String(id)));
  // Records that don't list their items: whatever is in the decks they made.
  const tops = rec.ids ?? [];
  return tops.length > 0 && !tops.some((top) =>
    e.db.all("SELECT i.id FROM items i JOIN decks d ON d.id = i.deck_id WHERE d.name = ? OR d.name LIKE ? ESCAPE '\\'", top, top.replace(/[\\%_]/g, "\\$&") + "::%").some((r) => !dead(r.id as string)),
  );
}

/** The n-th id tried for an item whose id Sync deleted, cut to fit the 200 characters an item id may have. */
const freshItemId = (id: string, n: number) => id.slice(0, 200 - `.r${n}`.length) + `.r${n}`;

/**
 * The ids a pack's items get here, as the ones that differ (pack id → id here). Sync never shows an item again under
 * an id it deleted (docs/sync.md), so such an item is installed as the first of `<id>.r1`, `<id>.r2`, … that Sync
 * hasn't deleted and the pack doesn't use. That depends only on the pack and the tombstones, which every device ends up
 * with, so devices that install the same pack pick the same ids and their items merge. `prev`, the entry's earlier
 * map, is kept while its ids live, so an update writes the same items. Without Sync, or with nothing deleted, it's empty.
 */
export function packItemIds(e: Etude, items: any[], prev?: Record<string, string>): Record<string, string> {
  const dead = deletedKeys(e.db, "items") ?? (() => false);
  const ids = [...new Set(items.map((it) => it?.id).filter((id): id is string => typeof id === "string" && ITEM_ID.test(id)))];
  const inPack = new Set(ids);
  const used = new Set<string>();
  const out: Record<string, string> = {};
  for (const id of ids) {
    const before = mapped(prev, id);
    const keep = before !== id && typeof before === "string" && ITEM_ID.test(before) && !dead(before) && !used.has(before);
    let to = keep ? before : !dead(id) && !used.has(id) ? id : "";
    for (let n = 1; !to; n++) {
      const next = freshItemId(id, n);
      if (!dead(next) && !used.has(next) && !inPack.has(next)) to = next;
    }
    used.add(to);
    if (to !== id) out[id] = to;
  }
  return out;
}

// ------------------------------------------------------------------ install

export async function installEntry(e: Etude, id: string, opts: { url?: string; dryRun?: boolean; kind?: MarketKind; allowPlugins?: boolean; grant?: string[] } = {}) {
  const url = opts.url ?? marketSettings(e).url;
  const index = await fetchIndex(url);
  const matches = index.entries.filter((x) => x.id === id && (!opts.kind || x.kind === opts.kind));
  if (!matches.length) throw new MarketError(`the market has no entry "${id}"`, 404);
  if (matches.length > 1) throw new MarketError(`"${id}" is both a ${matches.map((m) => m.kind).join(" and a ")}; pass the kind`, 409);
  if (opts.allowPlugins === false && matches[0].kind === "plugin") {
    throw new MarketError("the assistant can't install plugins from the Market: that's the user's choice, in Settings → Plugins or with the etude CLI.", 403);
  }
  const file = await fetchEntry(url, matches[0]);
  return installFile(e, file, { dryRun: opts.dryRun, allowPlugins: opts.allowPlugins, grant: opts.grant });
}

/**
 * Adds an entry file to the collection. Installing the same entry again updates it in place. Items whose ids Sync
 * deleted get fresh ones (`remap`, kept in the install record so updates follow it).
 */
export function installFile(e: Etude, file: MarketFile, opts: { dryRun?: boolean; allowPlugins?: boolean; grant?: string[] } = {}) {
  if (file?.kind === "plugin" && opts.allowPlugins === false) {
    throw new MarketError("the assistant can't install plugins from the Market: that's the user's choice, in Settings → Plugins or with the etude CLI.", 403);
  }
  const errors = checkEntry(file);
  if (errors.length) throw new MarketError(`invalid market entry: ${errors.join("; ")}`);
  const meta = metaOf(file);
  const prev = installedEntries(e)[meta.id];
  // A deck Sync took away is installed afresh.
  const had = !!prev && !(prev.kind === file.kind && installGone(e, prev));
  let result: "created" | "updated" | "unchanged";
  let ids: string[];
  let report: any;
  let remap: Record<string, string> = {};

  if (file.kind === "theme") {
    const custom = e.settings().themes;
    const want = String(file.content.id);
    // An update keeps the id it got the first time; a new install takes the published id when it's free.
    let themeId = prev?.kind === "theme" && custom.some((t) => t.id === prev.ids[0]) ? prev.ids[0] : want;
    if (!(prev?.kind === "theme" && themeId === prev.ids[0]) && (BUILTIN_THEMES.some((t) => t.id === themeId) || custom.some((t) => t.id === themeId))) {
      themeId = freeThemeId(want, custom.map((t) => t.id));
    }
    if (!THEME_ID.test(themeId)) themeId = freeThemeId(file.name, custom.map((t) => t.id));
    const old = custom.find((t) => t.id === themeId);
    const next = normalizeTheme({ ...file.content, id: themeId }).theme;
    result = !old ? "created" : JSON.stringify(old) === JSON.stringify(next) ? "unchanged" : "updated";
    if (!opts.dryRun && result !== "unchanged") e.saveTheme(next);
    ids = [themeId];
    report = { theme: themeId };
  } else if (file.kind === "plugin") {
    const pkg = file.content as PluginPackage & { hash?: string };
    const store = pluginsFor(e);
    const existing = store.get(pkg.manifest.id);
    if (opts.dryRun) {
      const h = pluginHash(pkg);
      result = !existing ? "created" : existing.hash === h ? "unchanged" : "updated";
      ids = [pkg.manifest.id];
      report = { plugin: pkg.manifest.id, hash: h, permissions: pkg.manifest.permissions };
    } else {
      // Never silently auto-grant declared permissions on fresh Market installs; users explicitly approve
      // pending permissions in Settings → Plugins (or pass explicit `grant`).
      const res = store.install(pkg, {
        source: "market",
        expectedHash: typeof pkg.hash === "string" ? pkg.hash : undefined,
        enable: !existing,
        grant: !existing ? (opts.grant ?? []) : opts.grant,
      });
      result = res.status === "installed" ? "created" : res.status;
      ids = [res.plugin.id];
      report = { plugin: res.plugin.id, hash: res.plugin.hash, pausedForPermissions: res.pausedForPermissions, pendingPermissions: res.plugin.pendingPermissions };
    }
  } else if (file.kind === "course") {
    const pkg = file.content as CoursePackage & { hash?: string };
    const store = coursesFor(e);
    const existing = store.get(pkg.manifest.id);
    if (opts.dryRun) {
      const h = courseHash(pkg);
      result = !existing ? "created" : existing.hash === h ? "unchanged" : "updated";
      ids = [pkg.manifest.id];
      report = { course: pkg.manifest.id, hash: h, lessons: pkg.manifest.lessons?.length ?? 0 };
    } else {
      const res = store.install(pkg, { source: "market", expectedHash: typeof pkg.hash === "string" ? pkg.hash : undefined });
      result = res.status === "installed" ? "created" : res.status;
      ids = [res.course.id];
      report = { course: res.course.id, hash: res.course.hash, lessons: res.course.manifest.lessons?.length ?? 0 };
    }
  } else {
    const pack = file.content;
    remap = packItemIds(e, pack.items ?? [], prev?.kind === file.kind ? prev.remap : undefined);
    const r = e.importPack(pack, { dryRun: opts.dryRun, ids: remap });
    report = r;
    const changed = r.items.created + r.items.updated + r.types.created + r.types.updated + r.assets.created + r.assets.updated + r.assets.removed;
    result = had ? (changed ? "updated" : "unchanged") : "created";
    ids =
      file.kind === "type"
        ? (pack.types ?? []).map((t: any) => t.id)
        : [...new Set(([...(pack.decks ?? []).map((d: any) => d.name), ...(pack.items ?? []).map((i: any) => i.deck)] as string[]).filter(Boolean).map((n) => n.split("::")[0].trim()))];
  }
  const moved = Object.keys(remap).length > 0;
  if (!opts.dryRun) recordInstall(e, meta.id, { kind: meta.kind, name: meta.name, version: meta.version, updated: meta.updated, at: new Date().toISOString(), ids, ...(moved ? { remap } : {}) });
  return { entry: meta, result, ids, dryRun: !!opts.dryRun, report, ...(moved ? { remap } : {}) };
}

/** The ids a pack's items have in this collection, after an install's `remap`. */
export const installedItemIds = (items: any[], remap?: Record<string, string>) => items.map((it) => mapped(remap, String(it?.id)));

// ------------------------------------------------------------------ publish

export interface SubmissionInput {
  kind: MarketKind;
  /** Theme id, deck name, or type id in this collection. */
  ref: string;
  id?: string;
  name?: string;
  description?: string;
  author?: string;
  tags?: string[];
  version?: string;
  /** Card types: how many of your items of the type ride along as examples (default 3). */
  examples?: number;
}

const stripType = (def: any) => {
  const { updated: _u, builtin: _b, ...rest } = def;
  return rest;
};

/** Builds the entry file for something in this collection. */
export function buildSubmission(e: Etude, input: SubmissionInput): MarketFile {
  const { kind, ref } = input;
  if (!MARKET_KINDS.includes(kind)) throw new MarketError(`kind must be one of ${MARKET_KINDS.join(", ")}`);
  if (!ref?.trim()) throw new MarketError(`say which ${kind} to publish`);
  let content: any;
  let name = input.name?.trim();
  let description = input.description?.trim() ?? "";

  if (kind === "theme") {
    const t = e.theme(ref);
    if (t.builtin) throw new MarketError(`"${t.name}" ships with Etude already; publish a copy you made from it`);
    const { builtin: _b, ...plain } = t;
    content = plain;
    name ||= t.name;
  } else if (kind === "deck") {
    const d = e.deck(ref);
    content = e.exportPack({ includeMedia: false, deck: d.name, name: name || d.name });
    if (!content.items.length) throw new MarketError(`deck "${d.name}" has no active items to share`);
    delete content.exported;
    name ||= d.name.split("::").pop()!;
    description ||= d.description ?? "";
  } else if (kind === "plugin") {
    const store = pluginsFor(e);
    const installed = store.packageOf(ref);
    const pkg: PluginPackage = installed ? { manifest: installed.manifest, files: installed.files } : loadPluginDir(ref);
    const pe = checkPlugin(pkg);
    if (pe.length) throw new MarketError(`plugin check failed: ${pe.join("; ")}`);
    content = { manifest: pkg.manifest, files: pkg.files, hash: pluginHash(pkg) };
    name ||= pkg.manifest.name;
    description ||= pkg.manifest.description;
  } else if (kind === "course") {
    const store = coursesFor(e);
    const installed = store.packageOf(ref);
    const pkg: CoursePackage = installed ? { manifest: installed.manifest, html: installed.html } : loadCourseSource(ref);
    const ce = checkCourse(pkg);
    if (ce.length) throw new MarketError(`course check failed: ${ce.join("; ")}`);
    const entryId = input.id?.trim() || pkg.manifest.id;
    const finalPkg: CoursePackage = { manifest: { ...pkg.manifest, id: entryId }, html: pkg.html };
    content = { manifest: finalPkg.manifest, html: finalPkg.html, hash: courseHash(finalPkg) };
    name ||= finalPkg.manifest.name;
    description ||= finalPkg.manifest.description ?? "";
  } else {
    const def = e.typeWithAssets(ref) as CardTypeDef & { builtin?: boolean };
    def.builtin = e.type(ref).builtin;
    const shipped = e.listTypes().find((t) => t.id === ref);
    if (def.builtin && !shipped?.edited) throw new MarketError(`"${def.name}" ships with Etude already; publish your own type`);
    const n = Math.max(0, Math.min(20, input.examples ?? 3));
    const sample = n ? e.exportPack({ includeMedia: false, query: `type:${ref}` }) : { items: [], decks: [], presets: [] };
    const items = sample.items.slice(0, n);
    const used = new Set(items.flatMap((i: any) => i.deck.split("::").map((_: string, k: number, a: string[]) => a.slice(0, k + 1).join("::"))));
    content = {
      etude: "pack/1",
      name: name || def.name,
      types: [stripType(def)],
      decks: (sample.decks ?? []).filter((d: any) => used.has(d.name)).map((d: any) => ({ name: d.name, description: d.description })),
      items,
    };
    name ||= def.name;
    description ||= def.description ?? "";
  }
  const file: MarketFile = {
    etudeMarket: 1,
    kind,
    id: input.id?.trim() || slugify(name!) || slugify(ref),
    name: name!,
    description,
    author: input.author?.trim() || "anonymous",
    tags: (input.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 12),
    version: input.version?.trim() || "1",
    updated: new Date().toISOString().slice(0, 10),
    content,
  };
  const errors = checkEntry(file);
  if (errors.length) throw new MarketError(`can't publish this: ${errors.join("; ")}`);
  const bytes = Buffer.byteLength(JSON.stringify(file));
  if (bytes > MAX_ENTRY_BYTES) throw new MarketError(`this ${kind} is ${(bytes / 1e6).toFixed(1)} MB; the market takes up to ${MAX_ENTRY_BYTES / 1024 / 1024} MiB per entry`);
  return file;
}

/** Pretty JSON for entry files: readable diffs in pull requests. */
export const entryJson = (file: MarketFile) => JSON.stringify(file, null, 2) + "\n";

/** A GitHub page where someone without `gh` can add the file by hand (GitHub forks for them). */
export function manualPublishUrl(repo: string, file: MarketFile): string {
  const path = entryPath(file.kind, file.id);
  const text = entryJson(file);
  if (text.length <= 6000) return `https://github.com/${repo}/new/main?filename=${encodeURIComponent(path)}&value=${encodeURIComponent(text)}`;
  return `https://github.com/${repo}/upload/main/entries/${file.kind}s`;
}

type Gh = (args: string[], input?: unknown) => any;

function ghRunner(bin = process.env.ETUDE_GH || "gh"): Gh {
  return (args, input) => {
    let out: string;
    try {
      out = execFileSync(bin, args, { input: input === undefined ? undefined : JSON.stringify(input), encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], timeout: 60_000, maxBuffer: 64 * 1024 * 1024 });
    } catch (err: any) {
      if (err?.code === "ENOENT") throw new MarketError("the GitHub CLI (gh) isn't installed", 424);
      const msg = String(err?.stderr || err?.message || err).trim().split("\n").filter((l: string) => !/^mise /.test(l)).join(" ");
      throw Object.assign(new MarketError(`gh ${args.slice(0, 2).join(" ")}: ${msg}`, 502), { stderr: msg });
    }
    // Version-manager shims (mise, asdf) can print a line of their own before gh's output.
    let t = out.trim();
    const start = t.search(/^[[{]/m);
    if (start > 0) t = t.slice(start);
    if (!t) return null;
    try {
      return JSON.parse(t);
    } catch {
      return t;
    }
  };
}

/** Whether publishing through `gh` works here, and as whom. */
export function ghStatus(gh: Gh = ghRunner()): { ok: boolean; login?: string; reason?: string } {
  try {
    const user = gh(["api", "user"]);
    return user?.login ? { ok: true, login: user.login } : { ok: false, reason: "gh isn't signed in" };
  } catch (e) {
    const m = (e as Error).message;
    return { ok: false, reason: /not installed/.test(m) ? m : /auth|login|401/i.test(m) ? "gh isn't signed in (run `gh auth login`)" : m };
  }
}

function publishSetup(opts: { repo?: string; gh?: Gh }) {
  const repo = opts.repo ?? MARKET_REPO;
  const gh = opts.gh ?? ghRunner();
  const status = ghStatus(gh);
  if (!status.ok) throw new MarketError(status.reason ?? "gh isn't available", 424);
  const login = status.login!;
  const [owner, name] = repo.split("/");
  const upstream = gh(["api", `repos/${repo}`]);
  const base = upstream?.default_branch ?? "main";
  const canPush = !!upstream?.permissions?.push;
  let target = repo;
  if (!canPush) {
    gh(["api", "-X", "POST", `repos/${repo}/forks`, "--input", "-"], { default_branch_only: true });
    target = `${login}/${name}`;
  }
  return { repo, gh, login, owner, base, canPush, target };
}

function publishCommitAndPr(file: MarketFile, ctx: ReturnType<typeof publishSetup>) {
  const { repo, gh, login, owner, base, canPush, target } = ctx;
  const head = gh(["api", `repos/${repo}/git/ref/heads/${base}`]);
  const branch = `${file.kind}-${file.id}-${Date.now().toString(36)}`;
  gh(["api", "-X", "POST", `repos/${target}/git/refs`, "--input", "-"], { ref: `refs/heads/${branch}`, sha: head.object.sha });
  const path = entryPath(file.kind, file.id);
  let sha: string | undefined;
  try {
    sha = gh(["api", `repos/${target}/contents/${path}?ref=${branch}`])?.sha;
  } catch {
    sha = undefined;
  }
  const verb = sha ? "Update" : "Add";
  const label = file.kind === "type" ? "card type" : file.kind;
  gh(["api", "-X", "PUT", `repos/${target}/contents/${path}`, "--input", "-"], {
    message: `${verb} ${label}: ${file.name}`,
    content: Buffer.from(entryJson(file)).toString("base64"),
    branch,
    ...(sha ? { sha } : {}),
  });
  const body = [
    `${verb}s the ${label} **${file.name}** by ${file.author}.`,
    "",
    file.description || "",
    "",
    `Published from Etude with \`etude market publish\`. The check on this pull request validates the file; the index updates itself after merge.`,
  ].join("\n");
  const pr = gh(["api", "-X", "POST", `repos/${repo}/pulls`, "--input", "-"], {
    title: `${verb} ${label}: ${file.name}`,
    head: canPush ? branch : `${login}:${branch}`,
    base,
    body,
    maintainer_can_modify: true,
  });
  return { url: pr.html_url as string, number: pr.number as number, branch, repo, fork: canPush ? null : target, path, updated: !!sha, login, owner };
}

/**
 * Opens a pull request adding (or updating) the entry file without blocking the event loop while waiting
 * for a newly created fork to become ready.
 */
export async function publishFileAsync(file: MarketFile, opts: { repo?: string; gh?: Gh } = {}) {
  const ctx = publishSetup(opts);
  if (!ctx.canPush) {
    // A fresh fork takes a moment to exist; an old one may be behind.
    for (let i = 0; i < 10; i++) {
      try {
        ctx.gh(["api", "-X", "POST", `repos/${ctx.target}/merge-upstream`, "--input", "-"], { branch: ctx.base });
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }
  return publishCommitAndPr(file, ctx);
}

/**
 * Opens a pull request adding (or updating) the entry file. Uses the signed-in `gh`: forks the
 * market repository when you can't push to it, commits the file on a new branch, opens the PR.
 */
export function publishFile(file: MarketFile, opts: { repo?: string; gh?: Gh } = {}) {
  const ctx = publishSetup(opts);
  if (!ctx.canPush) {
    // A fresh fork takes a moment to exist; an old one may be behind.
    for (let i = 0; i < 10; i++) {
      try {
        ctx.gh(["api", "-X", "POST", `repos/${ctx.target}/merge-upstream`, "--input", "-"], { branch: ctx.base });
        break;
      } catch {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
      }
    }
  }
  return publishCommitAndPr(file, ctx);
}

// ------------------------------------------------------------------ index (for the market repository)

/** Validates every entry file under `dir/entries` and builds the index. `install` dry-runs each into a scratch collection. */
export async function buildIndex(dir: string, opts: { repo?: string; dryRunInto?: () => Promise<Etude> } = {}) {
  const root = resolve(dir);
  const entries: IndexEntry[] = [];
  const problems: { path: string; errors: string[] }[] = [];
  const seen = new Map<string, string>();
  for (const kind of MARKET_KINDS) {
    const sub = join(root, "entries", `${kind}s`);
    if (!existsSync(sub)) continue;
    for (const f of readdirSync(sub).filter((f) => f.endsWith(".json")).sort()) {
      const path = `entries/${kind}s/${f}`;
      const full = join(sub, f);
      const errors: string[] = [];
      let file: any;
      try {
        file = JSON.parse(readFileSync(full, "utf8"));
      } catch (e) {
        problems.push({ path, errors: [`not valid JSON: ${(e as Error).message}`] });
        continue;
      }
      errors.push(...checkEntry(file));
      if (!errors.length) {
        if (file.kind !== kind) errors.push(`kind is "${file.kind}" but the file is in entries/${kind}s`);
        if (`${file.id}.json` !== f) errors.push(`the file must be named ${file.id}.json`);
        const key = `${file.kind}:${file.id}`;
        if (seen.has(file.id)) errors.push(`id "${file.id}" is already used by ${seen.get(file.id)}`);
        seen.set(file.id, path);
        void key;
      }
      const bytes = statSync(full).size;
      if (bytes > MAX_ENTRY_BYTES) errors.push(`file is larger than ${MAX_ENTRY_BYTES} bytes`);
      if (!errors.length && opts.dryRunInto && (file.kind === "deck" || file.kind === "type")) {
        const scratch = await opts.dryRunInto();
        try {
          scratch.importPack(file.content, { dryRun: true });
        } catch (e) {
          errors.push(`import: ${(e as Error).message}`);
        } finally {
          scratch.close();
        }
      }
      if (errors.length) {
        problems.push({ path, errors });
        continue;
      }
      const ext = COVER_EXT.find((x) => existsSync(join(root, "covers", `${kind}s`, `${file.id}.${x}`)));
      const cover = ext ? `covers/${kind}s/${file.id}.${ext}` : undefined;
      if (cover && statSync(join(root, cover)).size > MAX_COVER_BYTES) {
        problems.push({ path: cover, errors: [`cover is larger than ${MAX_COVER_BYTES / 1024} KB`] });
        continue;
      }
      const mediaDir = join(root, "media", `${kind}s`, file.id);
      const media = existsSync(mediaDir) ? readdirSync(mediaDir).sort().map((f) => `media/${kind}s/${file.id}/${f}`) : [];
      const invalidMedia = media.filter((p) => !MARKET_MEDIA_PATH.test(p) || statSync(join(root, p)).size > MAX_MEDIA_BYTES);
      if (media.length > 12 || invalidMedia.length) {
        problems.push({ path: `media/${kind}s/${file.id}`, errors: ["Use at most 12 images/videos, lowercase slug filenames, at most 12 MB each."] });
        continue;
      }
      entries.push({ ...metaOf(file), path, bytes, ...(cover ? { cover } : {}), ...(media.length ? { media } : {}), summary: summarize(file) });
    }
  }
  entries.sort((a, b) => (b.updated || "").localeCompare(a.updated || "") || a.name.localeCompare(b.name));
  const index: MarketIndex = { etude: "market/1", generated: new Date().toISOString(), repo: opts.repo ?? MARKET_REPO, entries };
  return { index, problems };
}
