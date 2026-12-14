// Anonymous error reports, legacy daily counters (v1) and structured usage events (v2), sent to Etude's own
// server (sync.etude.study), never to a self-hosted Sync server. What is sent, and only that:
//   all batches: traffic class at collection time (production, internal or test)
//   errors: kind, a scrubbed message (≤300) and stack (≤4 KB), a fingerprint, a count, app version, platform, OS
//   usage (v1): daily counts of EVENT_NAMES, app version, platform
//   usage (v2): allowlisted behavioral events keyed by a local random install_id, session_id and seq; private
//     deck names are replaced with a salted local hash before queueing; string props accept only short tokens
//     without spaces or PII. Never linked to an Etude account or synced across devices.
// Settings → Privacy: "Send error reports" (on by default), "Share usage stats" (on by default, opt-out in
// Settings, with an option to reset the anonymous install id).
//
// Only the app sends: `etude serve` started by the desktop app (ETUDE_APP=desktop) and the core in the browser and
// phone apps call startTelemetry(). The `etude` command, agents and tests never do, and ETUDE_TELEMETRY=0 turns it
// off everywhere. The queue lives in $ETUDE_HOME/telemetry-queue.json; anything older than 7 days is dropped.
// etude-cloud validates and scrubs again (src/lib/telemetry.ts).
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import os from "node:os";
import type { Etude } from "./engine.ts";
import { installedEntries } from "./market.ts";
import { DEFAULT_PRIVACY, type Privacy } from "./privacy.ts";
import { onPrivacyOptOut, reconcileTelemetryPrivacy, updateTelemetryQueue, type StoredQueue } from "./privacy-effects.ts";
import { scrub as scrubText, type ResetTelemetryIdResult } from "./traffic-core.ts";
import { isClientTrafficClass, resolveTraffic, trafficHeaders, type ClientTrafficClass } from "./traffic.ts";
import { ETUDE_ROOT } from "./update.ts";

export const TELEMETRY_SERVER = "https://sync.etude.study";

export const EVENT_NAMES = [
  "app.open",
  "onboarding.finish",
  "onboarding.skip",
  "study.session",
  "card.reviewed",
  "ai.grade",
  "ai.feedback",
  "ask.open",
  "ask.message",
  "market.open",
  "market.install",
  "import.anki",
  "import.pack",
  "deck.create",
  "occlusion.create",
  "type.edit",
  "sync.setup",
  "theme.change",
  "browse.open",
  "stats.open",
  "watch.open",
] as const;
export type EventName = (typeof EVENT_NAMES)[number];
export const isEventName = (s: unknown): s is EventName => typeof s === "string" && (EVENT_NAMES as readonly string[]).includes(s);

/** Structured behavioral events (v2), kept in lockstep with etude-cloud/src/lib/telemetry.ts. */
export const STREAM_EVENT_NAMES = [
  "session.start",
  "session.end",
  "onboarding.step",
  "onboarding.finish",
  "onboarding.skip",
  "screen.view",
  "ui.click",
  "ui.impression",
  "deck.open",
  "deck.action",
  "study.start",
  "study.complete",
  "study.abandon",
  "card.shown",
  "card.answered",
  "deck.event",
  "ask.open",
  "ask.message",
  "market.open",
  "market.view",
  "market.install",
  "sync.setup",
  "ai.setup",
  "import.anki",
  "import.pack",
  "note.create",
] as const;
export type StreamEventName = (typeof STREAM_EVENT_NAMES)[number];
const STREAM_EVENT_SET = new Set<string>(STREAM_EVENT_NAMES);
export const isStreamEventName = (s: unknown): s is StreamEventName => typeof s === "string" && STREAM_EVENT_SET.has(s);

export const DECK_SOURCES = ["", "market", "custom", "anki"] as const;
export type DeckSource = (typeof DECK_SOURCES)[number];
const DECK_SOURCE_SET = new Set<string>(DECK_SOURCES);

export type PropValue = string | number | boolean;

/** The usage counter an app route stands for (POST /api/decks → deck.create), or null. AI grades are counted from the answer. */
export function usageEventFor(method: string, path: string): EventName | null {
  const m = method.toUpperCase();
  if (m === "POST") {
    if (path === "/api/study/submit" || path === "/api/study/rate" || path === "/api/watch/grade") return "card.reviewed";
    if (path === "/api/study/feedback") return "ai.feedback";
    if (path === "/api/anki/import") return "import.anki";
    if (path === "/api/import") return "import.pack";
    if (path === "/api/market/install") return "market.install";
    if (path === "/api/decks") return "deck.create";
    if (path === "/api/occlusion") return "occlusion.create";
    if (path === "/api/sync/setup") return "sync.setup";
    if (/^\/api\/agent\/conversations\/[^/]+\/messages$/.test(path)) return "ask.message";
  }
  if (m === "PUT") {
    if (/^\/api\/types\/[^/]+$/.test(path)) return "type.edit";
    if (path === "/api/theme") return "theme.change";
  }
  return null;
}

/** High-level v2 stream event triggered directly by an app API write, or null. */
export function streamEventFor(method: string, path: string): StreamEventName | null {
  const m = method.toUpperCase();
  if (m === "POST") {
    if (path === "/api/anki/import") return "import.anki";
    if (path === "/api/import") return "import.pack";
    if (path === "/api/market/install") return "market.install";
    if (path === "/api/sync/setup") return "sync.setup";
    if (path === "/api/notes") return "note.create";
    if (/^\/api\/agent\/conversations\/[^/]+\/messages$/.test(path)) return "ask.message";
  }
  return null;
}

export type Platform = "mac" | "win" | "linux" | "ios" | "android" | "web";

export { DEFAULT_PRIVACY, type Privacy };

const FLUSH_LEASE_MS = 60_000;
const KEEP_MS = 7 * 86400_000;
const MAX_ERRORS = 50;
const MAX_EVENTS = 2_000;
const BATCH_IMMEDIATE = 50;
const FLUSH_EVERY_MS = 5 * 60_000;
const FLUSH_EVENTS_MS = 60_000;
const FIRST_FLUSH_MS = 15_000;
const SESSION_IDLE_MS = 30 * 60_000;

const SCREEN_RE = /^[a-z0-9][a-z0-9_.:/-]{0,47}$/;
const TARGET_RE = /^[a-z0-9][a-z0-9_.:/-]{0,63}$/;
const DECK_ID_RE = /^[a-z0-9][a-z0-9_.:-]{0,63}$/;
const PROP_KEY_RE = /^[a-z][a-z0-9_]{0,31}$/;
const PROP_TOKEN_RE = /^[a-zA-Z0-9_.:/-]{1,64}$/;
const MAX_PROP_KEYS = 12;
const MAX_PROPS_BYTES = 512;

export const scrub = (text: string) => scrubText(text, ETUDE_ROOT);

const cut = (s: string, max: number) => (s.length <= max ? s : s.slice(0, max).replace(/[\uD800-\uDBFF]$/, ""));

/** Keeps only safe token/number/boolean properties (never free text, emails, URLs or user content). */
export function sanitizeProps(raw: unknown): Record<string, PropValue> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, PropValue> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_PROP_KEYS) break;
    if (!PROP_KEY_RE.test(k) || v === undefined || v === null) continue;
    let val: PropValue | undefined;
    if (typeof v === "boolean") val = v;
    else if (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e12) val = Number.isInteger(v) ? v : Math.round(v * 10_000) / 10_000;
    else if (typeof v === "string" && PROP_TOKEN_RE.test(v) && !v.includes("://") && !/^\d{6,}$/.test(v)) val = v;
    if (val === undefined) continue;
    out[k] = val;
    if (Buffer.byteLength(JSON.stringify(out), "utf8") > MAX_PROPS_BYTES) {
      delete out[k];
      break;
    }
    count++;
  }
  return out;
}

const cleanToken = (v: unknown, re: RegExp): string => {
  if (typeof v !== "string") return "";
  const s = v.trim().toLowerCase();
  return re.test(s) ? s : "";
};

/** FNV-1a, two 32-bit halves: 16 hex digits. Same error, same fingerprint, on every platform. */
function fnv(s: string): string {
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c ^ (a & 0xff), 0x01000193) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

/** Groups an error by its kind, its message without numbers, and the function names of the first frames. */
export function fingerprint(kind: string, message: string, stack: string): string {
  const frames = stack
    .split("\n")
    .map((l) => l.trim().replace(/\b[a-z][\w+.-]*:\/\/[^/\s)]*/gi, "").replace(/:\d+(:\d+)?\)?$/, "").replace(/[?#].*$/, "").replace(/-[A-Za-z0-9_]{8,}\.js/g, ".js"))
    .filter(Boolean)
    .slice(0, 4)
    .join("|");
  return fnv(`${kind}\n${message.replace(/\d+/g, "#")}\n${frames}`);
}

export interface ReportInput {
  kind: string;
  message: string;
  stack?: string;
}

export interface TrackEventInput {
  event: string;
  screen?: string;
  target?: string;
  /** Local deck name: resolved to a Market slug or a salted local hash before queueing (never stored raw). */
  deckName?: string;
  deckSource?: DeckSource;
  deckId?: string;
  props?: Record<string, unknown>;
  ts?: number;
}

interface QueuedError {
  traffic: ClientTrafficClass;
  kind: string;
  message: string;
  stack: string;
  fingerprint: string;
  count: number;
  version: string;
  platform: Platform;
  os: string;
  at: number;
}
function sameError(a: QueuedError, b: QueuedError) {
  return a.fingerprint === b.fingerprint && a.version === b.version && a.platform === b.platform && a.os === b.os && a.traffic === b.traffic;
}

interface QueuedEvent {
  traffic: ClientTrafficClass;
  session_id: string;
  seq: number;
  ts: number;
  event: StreamEventName;
  screen?: string;
  target?: string;
  deck_source?: DeckSource;
  deck_id?: string;
  props?: Record<string, PropValue>;
  version: string;
  platform: Platform;
  os: string;
}
const eventKey = (ev: QueuedEvent) => `${ev.session_id}|${ev.seq}|${ev.traffic}`;

interface Queue extends StoredQueue {
  errors: QueuedError[];
  /** `day|name|version|platform|traffic` → count (legacy v1) */
  counters: Record<string, number>;
  /** UTC day app.open was last counted, so it counts once per install per day. */
  openDay?: string;
  /** Random per-install UUID (v2), never linked to an account or synced. */
  installId?: string;
  /** Random local salt for hashing private deck names so they never leave the device. */
  deckSalt?: string;
  /** Structured behavioral events (v2). */
  events: QueuedEvent[];
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ status: number }>;

export interface TelemetryHost {
  platform: Platform;
  os: string;
  /** Overrides for tests. */
  fetch?: FetchLike;
  now?: () => number;
  /** Where to send; ETUDE_TELEMETRY_URL, else sync.etude.study. Never the person's own Sync server. */
  server?: string;
  /** An automated browser (navigator.webdriver): nothing is sent unless ETUDE_TELEMETRY=1. */
  automated?: boolean;
  traffic?: ClientTrafficClass;
}

const nodePlatform = (): Platform => (process.platform === "darwin" ? "mac" : process.platform === "win32" ? "win" : "linux");
const nodeOs = (): string => {
  const r = String(os.release?.() ?? "").split(".").slice(0, 2).join(".");
  return process.platform === "darwin" ? `Darwin ${r}` : process.platform === "win32" ? `Windows ${r}` : `Linux ${r}`;
};

/** Off when ETUDE_TELEMETRY is 0/off/false/no, under `node --test`, or (unless ETUDE_TELEMETRY=1) in an automated browser. */
export function telemetryAllowed(env: Record<string, string | undefined> = process.env, automated = false): boolean {
  const v = (env.ETUDE_TELEMETRY ?? "").trim().toLowerCase();
  if (/^(0|off|false|no)$/.test(v)) return false;
  if (/^(1|on|true|yes)$/.test(v)) return true;
  if (env.NODE_TEST_CONTEXT) return false;
  return !automated;
}

let appVersion: string | null = null;
/** This build's version (package.json), for reports to Etude's server. */
export function version(): string {
  if (appVersion) return appVersion;
  try {
    appVersion = String(JSON.parse(String(readFileSync(join(ETUDE_ROOT, "package.json"), "utf8"))).version);
  } catch {
    appVersion = "0.0.0";
  }
  return appVersion;
}

interface FlushResult {
  sentErrors: number;
  sentCounters: number;
  sentEvents: number;
}

export class Telemetry {
  readonly e: Etude;
  host: TelemetryHost | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private sending: Promise<FlushResult> | null = null;
  private flushAgain = false;
  private sessionInstallId?: string;
  private closeHooked = false;
  private sessionId: string | null = null;
  private sessionSeq = 0;
  private sessionStartedAt = 0;
  private lastActivityAt = 0;
  private lastVerifiedRaw: string | null = null;
  constructor(e: Etude) {
    this.e = e;
    e.onClose(onPrivacyOptOut(e.home, (privacy) => {
      if (!privacy.usageStats) this.clearSession();
    }));
  }

  /** Registers the DB close hook once so timers always stop when the collection closes. */
  hookClose() {
    if (this.closeHooked) return;
    this.closeHooked = true;
    this.e.onClose(() => this.stop());
  }

  /** Sending is on for this process: the app started it, and the environment allows it. */
  get active(): boolean {
    return !!this.host && this.allowed();
  }
  allowed(env: Record<string, string | undefined> = process.env): boolean {
    return telemetryAllowed(env, this.host?.automated);
  }
  private resolveMode(env: Record<string, string | undefined> = process.env) {
    return resolveTraffic(this.e.home, { env, automated: this.host?.automated, traffic: this.host?.traffic });
  }
  get traffic(): ClientTrafficClass {
    return this.resolveMode().traffic;
  }
  modeStatus(env: Record<string, string | undefined> = process.env) {
    return { ...this.resolveMode(env), allowed: this.allowed(env), ...this.prefs() };
  }
  private now() {
    return this.host?.now?.() ?? Date.now();
  }
  prefs(): Privacy {
    const p = (this.e.settings() as { privacy?: Partial<Privacy> }).privacy ?? {};
    return { errorReports: p.errorReports ?? DEFAULT_PRIVACY.errorReports, usageStats: p.usageStats ?? DEFAULT_PRIVACY.usageStats };
  }
  private safePrefs(): Privacy | null {
    try {
      return this.prefs();
    } catch {
      return null;
    }
  }

  private withQueue<T>(edit: (q: Queue, privacy: Privacy, getTraffic: () => ClientTrafficClass) => T): T | undefined {
    // A preview or an uncommitted opt-in must never change installation storage.
    try {
      if (this.e.db.sql.isTransaction) return;
      let resolvedTraffic: ClientTrafficClass | null = null;
      const getTraffic = () => (resolvedTraffic ??= this.traffic);
      return updateTelemetryQueue(
        this.e,
        (stored, privacy, raw) => {
          const skipScrub = raw !== null && raw === this.lastVerifiedRaw;
          const queue = this.load(stored, skipScrub, getTraffic);
          if (this.sessionInstallId !== queue.installId) this.clearSession();
          return { queue, result: edit(queue, privacy, getTraffic) };
        },
        (written) => {
          this.lastVerifiedRaw = written;
        },
      );
    } catch (error) {
      // Reporting must not break the app when storage is unavailable.
      if (!this.safePrefs() || (error instanceof Error && "code" in error)) return;
      throw error;
    }
  }

  private load(j: StoredQueue, skipScrub: boolean, getTraffic: () => ClientTrafficClass): Queue {
    const q: Queue = {
      reconciledRevocations: j.reconciledRevocations,
      flushClaim: j.flushClaim,
      errors: Array.isArray(j.errors) ? j.errors.filter((x): x is QueuedError => !!x && typeof x === "object") : [],
      counters: j.counters && typeof j.counters === "object" ? j.counters : {},
      openDay: typeof j.openDay === "string" ? j.openDay : undefined,
      installId: typeof j.installId === "string" ? j.installId : undefined,
      deckSalt: typeof j.deckSalt === "string" ? j.deckSalt : undefined,
      events: Array.isArray(j.events) ? j.events.filter((x): x is QueuedEvent => !!x && typeof x === "object") : [],
    };
    // Older queues had no traffic class. Classify them once, before any new entries can merge.
    if (!skipScrub && (q.errors.length || q.events.length || Object.keys(q.counters).length)) {
      const traffic = getTraffic();
      // Reports saved by older versions may still contain filenames and origins.
      for (const error of q.errors) {
        const message = cut(scrub(error.message), 300);
        const stack = cut(scrub(error.stack), 4096);
        if (message === error.message && stack === error.stack) continue;
        Object.assign(error, { message, stack, fingerprint: fingerprint(error.kind, message, stack) });
      }
      for (const item of [...q.errors, ...q.events]) {
        if (isClientTrafficClass(item.traffic)) continue;
        item.traffic = traffic;
      }
      for (const [key, count] of Object.entries(q.counters)) {
        const parts = key.split("|");
        if (isClientTrafficClass(parts[4])) continue;
        delete q.counters[key];
        if (parts.length === 4) {
          const next = `${key}|${traffic}`;
          q.counters[next] = Math.min(10_000, (q.counters[next] ?? 0) + count);
        }
      }
    }
    return q;
  }

  private ensureIdentity(q: Queue) {
    q.installId ||= randomUUID().toLowerCase();
    q.deckSalt ||= randomBytes(32).toString("hex");
    return { installId: q.installId, deckSalt: q.deckSalt };
  }

  private ensureSession(now: number, forceNew = false): { sessionId: string; seq: number } {
    if (forceNew || !this.sessionId || (this.lastActivityAt && now - this.lastActivityAt > SESSION_IDLE_MS)) {
      this.sessionId = randomUUID().toLowerCase();
      this.sessionSeq = 0;
      this.sessionStartedAt = now;
    }
    this.lastActivityAt = now;
    const seq = this.sessionSeq++;
    return { sessionId: this.sessionId, seq };
  }

  /** Resolves a local deck name to either a public Market slug or an irreversible per-install salted hash. */
  resolveDeck(deckName: string, hint?: DeckSource): { deckSource: DeckSource; deckId: string } {
    return this.withQueue((q, p) => p.usageStats ? this.deckForQueue(q, deckName, hint) : undefined) ?? { deckSource: "", deckId: "" };
  }

  private deckForQueue(
    q: Queue,
    deckName: string,
    hint?: DeckSource,
    getInstalled?: () => ReturnType<typeof installedEntries>,
  ): { deckSource: DeckSource; deckId: string } {
    const trimmed = deckName.trim();
    if (!trimmed) return { deckSource: "", deckId: "" };
    try {
      const installed = getInstalled ? getInstalled() : installedEntries(this.e);
      for (const [slug, rec] of Object.entries(installed)) {
        if (rec.kind !== "deck" && rec.kind !== "course") continue;
        const tops = rec.ids ?? [];
        const matched = tops.some((top) => trimmed === top || trimmed.startsWith(top + "::"));
        if (matched) {
          const cleanSlug = cleanToken(slug, DECK_ID_RE);
          if (cleanSlug) return { deckSource: "market", deckId: cleanSlug };
        }
      }
    } catch {}
    const { deckSalt } = this.ensureIdentity(q);
    const topDeck = trimmed.split("::")[0];
    const hash = createHash("sha256").update(`${deckSalt}\0${topDeck}`).digest("hex").slice(0, 16);
    return { deckSource: hint === "anki" ? "anki" : "custom", deckId: `h_${hash}` };
  }

  /** Rotates the anonymous install id and local deck hash salt, dropping queued usage events. */
  resetId(): { installId: string } | null {
    const result = this.withQueue((q, privacy) => {
      if (!privacy.usageStats) return null;
      delete q.installId;
      delete q.deckSalt;
      q.events = [];
      this.clearSession();
      return { installId: this.ensureIdentity(q).installId };
    });
    if (result === undefined) throw new Error("Telemetry queue unavailable");
    return result;
  }

  /** Queues an error report (scrubbed here, before it is stored or sent). False when reports are off. */
  report(input: ReportInput): boolean {
    if (!this.active) return false;
    const kind = /^[a-z][a-z0-9_.-]{0,39}$/.test(input.kind) ? input.kind : "error";
    const message = cut(scrub(String(input.message ?? "")), 300);
    const stack = cut(scrub(String(input.stack ?? "")), 4096);
    const fp = fingerprint(kind, message, stack);
    const queued = this.withQueue((q, privacy, getTraffic) => {
      if (!privacy.errorReports) return false;
      const item = { traffic: getTraffic(), kind, message, stack, fingerprint: fp, count: 1, version: version(), platform: this.host!.platform, os: this.host!.os, at: this.now() };
      const same = q.errors.find((x) => sameError(x, item));
      if (same) same.count = Math.min(10_000, same.count + 1);
      else {
        q.errors.push(item);
        if (q.errors.length > MAX_ERRORS) q.errors.splice(0, q.errors.length - MAX_ERRORS);
      }
      return true;
    });
    if (queued) this.kick();
    return !!queued;
  }

  /** Adds to today's counter for an allowlisted v1 event. False when usage stats are off or the name isn't allowed. */
  count(name: string, n = 1): boolean {
    if (!this.active || !isEventName(name)) return false;
    const counted = this.withQueue((q, privacy, getTraffic) => {
      if (!privacy.usageStats) return false;
      const traffic = getTraffic();
      const day = new Date(this.now()).toISOString().slice(0, 10);
      if (name === "app.open") {
        if (q.openDay === day) return true;
        q.openDay = day;
        n = 1;
      }
      const key = `${day}|${name}|${version()}|${this.host!.platform}|${traffic}`;
      q.counters[key] = Math.min(10_000, (q.counters[key] ?? 0) + Math.max(1, Math.floor(n)));
      return true;
    });
    if (counted) this.kick();
    return !!counted;
  }

  /** Queues a structured behavioral event (v2). Private deck names are hashed locally before storage. */
  record(input: TrackEventInput): boolean {
    if (!this.active || !isStreamEventName(input.event)) return false;
    return this.recordBatch([input]) > 0;
  }

  /** Queues a batch of structured behavioral events (v2) inside a single queue lock and write. */
  recordBatch(inputs: readonly TrackEventInput[]): number {
    if (!this.active || !inputs.length) return 0;
    const valid: { input: TrackEventInput; event: StreamEventName }[] = [];
    for (const input of inputs) {
      if (!input || typeof input !== "object" || !isStreamEventName(input.event)) continue;
      valid.push({ input, event: input.event });
    }
    if (!valid.length) return 0;
    const outcome = this.withQueue((q, privacy, getTraffic) => {
      if (!privacy.usageStats) return { queued: 0, size: 0 };
      const traffic = getTraffic();
      let installed: ReturnType<typeof installedEntries> | undefined;
      const getInstalled = () => (installed ??= installedEntries(this.e));
      for (const { input, event } of valid) {
        this.appendEvent(q, input, event, traffic, getInstalled);
      }
      return { queued: valid.length, size: q.events.length };
    });
    if (!outcome || !outcome.queued) return 0;
    if (outcome.size >= BATCH_IMMEDIATE) void this.flush().catch(() => {});
    else this.kick();
    return outcome.queued;
  }

  private appendEvent(
    q: Queue,
    input: TrackEventInput,
    event: StreamEventName,
    traffic: ClientTrafficClass,
    getInstalled?: () => ReturnType<typeof installedEntries>,
  ) {
    const currentNow = this.now();
    const now = typeof input.ts === "number" && Number.isInteger(input.ts) && Math.abs(input.ts - currentNow) <= 86400_000 ? input.ts : currentNow;
    this.sessionInstallId = this.ensureIdentity(q).installId;
    const forceNew = event === "session.start" && (!this.sessionId || this.sessionSeq > 0);
    const { sessionId, seq } = this.ensureSession(now, forceNew);

    const screen = cleanToken(input.screen, SCREEN_RE);
    const target = cleanToken(input.target, TARGET_RE);
    let deckSource: DeckSource = "";
    let deckId = "";
    if (typeof input.deckName === "string" && input.deckName.trim()) {
      const resolved = this.deckForQueue(q, input.deckName, input.deckSource, getInstalled);
      deckSource = resolved.deckSource;
      deckId = resolved.deckId;
    } else if (input.deckId) {
      const ds = input.deckSource && DECK_SOURCE_SET.has(input.deckSource) ? input.deckSource : "";
      const di = cleanToken(input.deckId, DECK_ID_RE);
      if (ds && di) {
        deckSource = ds;
        deckId = di;
      }
    }
    const props = sanitizeProps(input.props);
    if (event === "session.end" && props.duration_ms === undefined && this.sessionStartedAt > 0) {
      props.duration_ms = Math.max(0, now - this.sessionStartedAt);
    }

    const item: QueuedEvent = {
      traffic,
      session_id: sessionId,
      seq,
      ts: now,
      event,
      ...(screen ? { screen } : {}),
      ...(target ? { target } : {}),
      ...(deckSource ? { deck_source: deckSource } : {}),
      ...(deckId ? { deck_id: deckId } : {}),
      ...(Object.keys(props).length ? { props } : {}),
      version: version(),
      platform: this.host!.platform,
      os: this.host!.os,
    };
    q.events.push(item);
    if (q.events.length > MAX_EVENTS) q.events.splice(0, q.events.length - MAX_EVENTS);
    if (event === "session.end") this.clearSession();
  }

  /** Ends the active session (if any), recording session.end with elapsed duration. */
  endSession(reason = "close", screen = "", extraProps?: Record<string, unknown>): boolean {
    if (!this.sessionId) return false;
    return this.record({ event: "session.end", screen, props: { ...extraProps, reason } });
  }

  private clearSession() {
    this.sessionInstallId = undefined;
    this.sessionId = null;
    this.sessionSeq = 0;
    this.sessionStartedAt = 0;
    this.lastActivityAt = 0;
  }

  /** Apply current preferences to an existing queue, including changes from another process. */
  applyPrefs() {
    const privacy = this.safePrefs();
    if (privacy) reconcileTelemetryPrivacy(this.e, { privacy });
  }

  /** What is waiting to be sent (Settings can show it; tests read it). */
  pending(): { errors: number; counters: number; events: number } {
    return this.withQueue((q) => ({ errors: q.errors.length, counters: Object.keys(q.counters).length, events: q.events.length }))
      ?? { errors: 0, counters: 0, events: 0 };
  }

  /** Sends soon (15 s) if nothing is scheduled yet. */
  kick() {
    if (!this.timer && this.host) this.schedule(FIRST_FLUSH_MS);
  }
  private schedule(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush()
        .catch(() => {})
        .finally(() => {
          if (this.host) this.schedule(this.pending().events ? FLUSH_EVENTS_MS : FLUSH_EVERY_MS);
        });
    }, ms);
    (this.timer as { unref?: () => void }).unref?.();
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.host = null;
  }

  /** Sends what is queued. Kept on network errors, 429 and 5xx; dropped once sent or refused (4xx). */
  flush(): Promise<FlushResult> {
    if (this.sending) {
      this.flushAgain = true;
      return this.sending;
    }
    // Publish the owner before a transport can synchronously request another flush.
    const owner = Promise.resolve().then(async () => {
      const total = { sentErrors: 0, sentCounters: 0, sentEvents: 0 };
      try {
        do {
          this.flushAgain = false;
          const pass = await this.flushNow();
          total.sentErrors += pass.sentErrors;
          total.sentCounters += pass.sentCounters;
          total.sentEvents += pass.sentEvents;
        } while (this.flushAgain);
        return total;
      } finally {
        if (this.sending === owner) this.sending = null;
      }
    });
    this.sending = owner;
    return owner;
  }

  private async flushNow(): Promise<FlushResult> {
    const out = { sentErrors: 0, sentCounters: 0, sentEvents: 0 };
    // Only snapshots leave the lock. Each acknowledgment edits a fresh queue.
    const ownerId = randomUUID();
    const snapshot = this.withQueue((queue) => {
      const now = this.now();
      if (queue.flushClaim && queue.flushClaim.expiresAt > now) return;
      const oldestDay = new Date(now - KEEP_MS).toISOString().slice(0, 10);
      queue.errors = queue.errors.filter((x) => now - x.at < KEEP_MS);
      queue.events = queue.events.filter((x) => now - x.ts < KEEP_MS);
      for (const k of Object.keys(queue.counters)) if (k.slice(0, 10) < oldestDay) delete queue.counters[k];
      if (!this.active || !(queue.errors.length || queue.events.length || Object.keys(queue.counters).length)) return;
      queue.flushClaim = { ownerId, expiresAt: now + FLUSH_LEASE_MS };
      return queue;
    });
    if (!snapshot) return out;
    try {
      return await this.deliver(snapshot, ownerId);
    } finally {
      this.withQueue((queue) => {
        if (queue.flushClaim?.ownerId === ownerId) delete queue.flushClaim;
      });
    }
  }

  private async deliver(snapshot: Queue, ownerId: string): Promise<FlushResult> {
    const out = { sentErrors: 0, sentCounters: 0, sentEvents: 0 };
    let q: Queue | undefined = snapshot;
    const acknowledge = (category: "errors" | "usage", generation: number, edit: (current: Queue) => void) =>
      this.withQueue((current) => {
        if (current.flushClaim?.ownerId !== ownerId || current.reconciledRevocations[category] !== generation) return;
        // Renew between requests so a long series of bounded batches keeps its claim.
        current.flushClaim.expiresAt = this.now() + FLUSH_LEASE_MS;
        edit(current);
        return current;
      });
    const fetchImpl: FetchLike = this.host!.fetch ?? ((url, init) => fetch(url, init));
    const base = (this.host!.server ?? process.env.ETUDE_TELEMETRY_URL ?? TELEMETRY_SERVER).replace(/\/+$/, "");
    const post = async (path: string, traffic: ClientTrafficClass, body: object): Promise<"done" | "retry"> => {
      try {
        const r = await fetchImpl(base + path, { method: "POST", headers: { "content-type": "application/json", ...trafficHeaders(traffic) }, body: JSON.stringify({ ...body, traffic }), signal: AbortSignal.timeout(15_000) });
        return r.status === 429 || r.status >= 500 ? "retry" : "done";
      } catch {
        return "retry";
      }
    };
    if (q.errors.length) {
      const errorsGen = q.reconciledRevocations.errors;
      const groups = new Map<string, QueuedError[]>();
      for (const x of q.errors) {
        const k = `${x.version}|${x.platform}|${x.os}|${x.traffic}`;
        (groups.get(k) ?? groups.set(k, []).get(k)!).push(x);
      }
      for (const list of groups.values()) {
        for (let i = 0; i < list.length; i += 20) {
          if (!this.active || !this.safePrefs()?.errorReports) return out;
          const chunk = list.slice(i, i + 20);
          for (const sent of chunk) {
            if (!q.errors.some((x) => sameError(x, sent) && x.at === sent.at && x.count >= sent.count)) return out;
          }
          const r = await post("/v1/telemetry/errors", chunk[0].traffic, { version: chunk[0].version, platform: chunk[0].platform, os: chunk[0].os, errors: chunk.map(({ kind, message, stack, fingerprint, count }) => ({ kind, message, stack, fingerprint, count })) });
          q = acknowledge("errors", errorsGen, (current) => {
            if (r === "done") {
              for (const sent of chunk) {
                const item = current.errors.find((x) => sameError(x, sent) && x.at === sent.at && x.count > 0);
                if (item) item.count -= sent.count;
              }
              current.errors = current.errors.filter((x) => x.count > 0);
            }
          });
          if (!q) return out;
          if (r === "retry") break;
          out.sentErrors += chunk.length;
        }
      }
    }
    if (!this.active) return out;
    const afterPrefs = this.safePrefs();
    if (afterPrefs?.usageStats && Object.keys(q.counters).length) {
      const usageGen = q.reconciledRevocations.usage;
      const groups = new Map<string, { day: string; name: string; count: number; key: string }[]>();
      for (const [key, count] of Object.entries(q.counters)) {
        const [day, name, v, platform, traffic] = key.split("|");
        const g = `${v}|${platform}|${traffic}`;
        (groups.get(g) ?? groups.set(g, []).get(g)!).push({ day, name, count, key });
      }
      for (const [g, list] of groups) {
        const [v, platform, traffic] = g.split("|");
        if (!isClientTrafficClass(traffic)) continue;
        for (let i = 0; i < list.length; i += 100) {
          if (!this.active || !this.safePrefs()?.usageStats) return out;
          const chunk = list.slice(i, i + 100);
          for (const sent of chunk) if ((q.counters[sent.key] ?? 0) < sent.count) return out;
          const r = await post("/v1/telemetry/events", traffic, { version: v, platform, counters: chunk.map(({ day, name, count }) => ({ day, name, count })) });
          q = acknowledge("usage", usageGen, (current) => {
            if (r === "done") {
              for (const { key, count } of chunk) {
                const left = (current.counters[key] ?? 0) - count;
                if (left > 0) current.counters[key] = left;
                else delete current.counters[key];
              }
            }
          });
          if (!q) return out;
          if (r === "retry") break;
          out.sentCounters += chunk.length;
        }
      }
    }
    if (!this.active) return out;
    const afterStreamPrefs = this.safePrefs();
    if (afterStreamPrefs?.usageStats && q.events.length && q.installId) {
      const usageGen = q.reconciledRevocations.usage;
      const installId = q.installId;
      const groups = new Map<string, QueuedEvent[]>();
      for (const ev of q.events) {
        const k = `${ev.version}|${ev.platform}|${ev.os}|${ev.traffic}`;
        (groups.get(k) ?? groups.set(k, []).get(k)!).push(ev);
      }
      for (const list of groups.values()) {
        for (let i = 0; i < list.length; i += 200) {
          if (!this.active || !this.safePrefs()?.usageStats || q.installId !== installId) return out;
          const chunk = list.slice(i, i + 200);
          const currentIds = new Set(q.events.map(eventKey));
          if (chunk.some((ev) => !currentIds.has(eventKey(ev)))) return out;
          const r = await post("/v1/telemetry/batch", chunk[0].traffic, {
            version: chunk[0].version,
            platform: chunk[0].platform,
            os: chunk[0].os,
            install_id: installId,
            events: chunk.map(({ session_id, seq, ts, event, screen, target, deck_source, deck_id, props }) => ({
              session_id,
              seq,
              ts,
              event,
              ...(screen ? { screen } : {}),
              ...(target ? { target } : {}),
              ...(deck_source ? { deck_source } : {}),
              ...(deck_id ? { deck_id } : {}),
              ...(props ? { props } : {}),
            })),
          });
          q = acknowledge("usage", usageGen, (current) => {
            if (r === "done" && current.installId === installId) {
              const sent = new Set(chunk.map(eventKey));
              current.events = current.events.filter((x) => !sent.has(eventKey(x)));
            }
          });
          if (!q) return out;
          if (r === "retry") break;
          out.sentEvents += chunk.length;
        }
      }
    }
    return out;
  }
}

const instances = new WeakMap<Etude, Telemetry>();
export function telemetryFor(e: Etude): Telemetry {
  let t = instances.get(e);
  if (!t) instances.set(e, (t = new Telemetry(e)));
  return t;
}

export function resetTelemetryId(e: Etude): ResetTelemetryIdResult {
  const result = telemetryFor(e).resetId();
  return result ? { ok: true, reset: true, installId: result.installId } : { ok: true, reset: false, reason: "usage_stats_disabled" };
}

/** Turns sending on for this process (the desktop app's engine, the browser and phone apps). */
export function startTelemetry(e: Etude, host: Partial<TelemetryHost> = {}): Telemetry {
  const t = telemetryFor(e);
  t.host = { platform: host.platform ?? nodePlatform(), os: host.os ?? nodeOs(), ...host } as TelemetryHost;
  t.hookClose();
  if (t.active) {
    const p = t.pending();
    if (p.errors || p.counters || p.events) t.kick();
  }
  return t;
}

/** A short OS name from a user agent ("iOS 26.1", "Android 16", "macOS", "Windows", "Linux"), for the web and phone apps. */
export function osFromUserAgent(ua: string): string {
  const ios = /(?:iPhone|iPad|iPod).*? OS (\d+)[_.](\d+)/.exec(ua);
  if (ios) return `iOS ${ios[1]}.${ios[2]}`;
  const android = /Android (\d+(?:\.\d+)?)/.exec(ua);
  if (android) return `Android ${android[1]}`;
  if (/Mac OS X/.test(ua)) return "macOS";
  if (/Windows/.test(ua)) return "Windows";
  if (/CrOS/.test(ua)) return "ChromeOS";
  if (/Linux/.test(ua)) return "Linux";
  return "";
}
