// Hosts a card in a sandboxed iframe. The card's code runs with an opaque origin and talks to
// the app only through postMessage, so a shared deck can't touch your data.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { api, type Grade } from "@/lib/api";
import { pageScheme, THEME_EVENT, useScheme } from "@/lib/theme";
import { cardStrings, I18N_EVENT, t, useI18n } from "@/lib/i18n";
import { etudeFetch, isLocal } from "@/lib/transport";
import { safeDecodeURIComponent } from "@/lib/http";
import { MEDIA_EVENT, MEDIA_STATE_EVENT, SYNC_RECEIVED_EVENT, mediaPending } from "@/lib/sync";
import { useFieldOnScreen } from "@/lib/field-on-screen";
import { connectMidi, subscribeMidi } from "@/lib/midi";
import { usePhone } from "@/lib/phone";
import { trackEvent } from "@/lib/telemetry";
import { phoneCardCss } from "@/components/card-frame-phone-css";

// Where the serverless builds keep the editor kit, from this bundle file (assets/…). A variable, so
// the bundler leaves it alone: the kit is built after the app.
const KIT = "../kit/kit.js";

export interface CardResult {
  grade: Grade;
  key: Record<string, unknown>;
  answer: unknown;
  /** Showing the key for inspection, not grading a real answer. */
  preview?: boolean;
}

export interface CardFrameHandle {
  /** Ask the card for its current answer; it replies through `onSubmit`. `anyway`: even one the card doesn't call
   * ready yet, when the app shows the card's field and the learner pressed Check with it empty (see `dock`). */
  collect(anyway?: boolean): void;
  /** Show the graded result. The card animates from its answer to it unless `morph` is false. */
  showResult(result: CardResult, opts?: { morph?: boolean }): void;
  focus(): void;
  /** Where the card's pieces are now, to hand to another frame as `morphFrom` (null when there's nothing to animate). */
  snapshot(): Promise<unknown[] | null>;
  /** Types into the card's field the app shows instead (see `dock`). */
  dockInput(value: string): void;
  /** While the learner types: the card shows only its picture, the frame `height` tall in all (null: the whole card). */
  stage(height: number | null): void;
  /** The iframe itself, to measure where the card sits. */
  frameElement(): HTMLIFrameElement | null;
  /** Play (or replay) `<audio>` elements inside the card sequentially. `scope: "answer"` skips front-side audio. */
  playAudio(opts?: { scope?: "all" | "answer"; skipSrcs?: string[] }): void;
  /** Stop any playing audio inside the card frame. */
  stopAudio(): void;
}

export interface CardPrompt {
  kicker: string;
  kickerColor: string;
  question: string;
  bottom: number;
}

/** The card's one text field, as the app shows it instead at the bottom of a phone screen (runtime/dock.js). */
export interface DockField {
  placeholder: string;
  value: string;
  type: string;
  inputMode: string;
  autocapitalize: string;
  autocomplete: string;
  spellcheck: boolean;
  maxLength: number | null;
  label: string;
  /** The same for as long as the card keeps the same field (its question may change meanwhile). */
  id: number;
  /** The card's question as plain text, and the line in capitals over it, with the colour the card gives it. */
  question: string;
  kicker: string;
  kickerColor: string;
  /** Whether the card has a picture it can show on its own while the learner types (`stage`). */
  picture: boolean;
}

interface Props {
  /** Served frame (`/frame/<type>`), or raw HTML for previews of unsaved types. */
  src?: string;
  html?: string;
  /** Changing this remounts the frame. */
  frameKey: string;
  view: Record<string, unknown>;
  mode?: "answer" | "result" | "preview";
  answer?: unknown;
  result?: CardResult | null;
  /** Scheduler-computed progress (`cards.sched_state`), exposed inside the card as `etude.progress`. */
  progress?: unknown;
  /** Called when the card invokes `etude.record(run)` to append an attempt and fold progress in place. */
  onRecord?(answer: unknown, durationMs?: number): Promise<{ attemptId: number | null; reviewId: number | null; grade: Grade; progress: unknown; due: string; state: number }>;
  className?: string;
  minHeight?: number;
  /** Focus on mount after user activation. True also allows an idle page, false keeps focus in the host. */
  autoFocus?: boolean;
  /** Tell the card how much screen height it can fill below its top (`etude.screen`), e.g. in focus mode. */
  fitScreen?: boolean;
  /** Study opts in only for the active game. The host owns fullscreen, not the sandbox. */
  allowFullScreen?: boolean;
  /** Pixels kept free under the card when fitting the screen (default 16), e.g. for a button. */
  fitMargin?: number;
  /**
   * Where the frame's top would be (page y) once the card fills the screen, when that isn't where it is now:
   * a page that centres a shorter card would otherwise hand it less height the smaller it is, and it shrinks.
   */
  fitTop?(): number | null;
  /** The card asked to leave focus mode (`etude.leaveFocus()`). */
  onLeaveFocus?(): void;
  /** `etude.reportProblem(kind)`: the card asks for the app's report dialog (study passes it for Market cards). */
  onReportProblem?(kind: "content" | "translation" | "bug"): void;
  /** Height to start at instead of `minHeight`, e.g. the frame this one replaces. */
  initialHeight?: number;
  /** A `snapshot()` of the frame this one replaces: the card animates from it once mounted. */
  morphFrom?: unknown[] | null;
  onMounted?(): void;
  /** Front-side `<audio>` source URLs reported after the question renders (for answer-side autoplay deduplication). */
  onAudioSrcs?(srcs: string[]): void;
  onSize?(height: number): void;
  /** The card animated into its result; `leaving` when some pieces went away (new ones then wait a beat). */
  onMorph?(leaving: boolean): void;
  onSubmit?(answer: unknown): void;
  onReady?(ready: boolean): void;
  /** Ask a card waiting for an answer for its one text field, to show at the bottom of the screen instead. */
  dock?: boolean;
  /** On a phone, the card shows only its question: the app takes the answer and shows it with the reference. */
  questionOnly?: boolean;
  /** The card's field the app now shows, or null when the card shows its own again. */
  onDock?(field: DockField | null): void;
  /** The card's top prompt and its bottom edge inside the frame, for sticky scroll. */
  onPrompt?(prompt: CardPrompt | null): void;
  /** Optional deck name for anonymous programmable-deck telemetry (`etude.track`); hashed locally by the core for private decks. */
  deckName?: string;
  onKey?(key: string): void;
  onError?(message: string): void;
}

// A type's saved preferences (etude.prefs), fetched once per type and kept current as cards save them.
const PREF_CACHE_MAX = 64;
const prefCache = new Map<string, Promise<Record<string, unknown>>>();
function keepPrefs(type: string, prefs: Promise<Record<string, unknown>>) {
  prefCache.delete(type);
  prefCache.set(type, prefs);
  if (prefCache.size > PREF_CACHE_MAX) prefCache.delete(prefCache.keys().next().value!);
  return prefs;
}
// Another device can change preferences, including while no card is open.
if (typeof window !== "undefined") window.addEventListener(SYNC_RECEIVED_EVENT, () => prefCache.clear());
const typeOfSrc = (src?: string) => {
  const m = src?.match(/^\/frame\/([^/?#]+)/);
  return m ? safeDecodeURIComponent(m[1]) : null;
};
/** Drops a type's cached preferences, e.g. after they were reset in Settings. */
export function forgetTypePrefs(type: string) {
  prefCache.delete(type);
}
function prefsFor(type: string | null): Promise<Record<string, unknown>> {
  if (!type) return Promise.resolve({});
  const kept = prefCache.get(type);
  if (kept) return keepPrefs(type, kept);
  // A failed read is not remembered: the next card asks again.
  const read: Promise<Record<string, unknown>> = api.typePrefs(type).catch(() => {
    if (prefCache.get(type) === read) prefCache.delete(type);
    return {};
  });
  return keepPrefs(type, read);
}

// Local (serverless) frame HTML cache, keyed by versioned `/frame/<type>?v=<updated>` URL.
// Keeping a synchronous mirror alongside the promise cache lets consecutive cards of the same type
// render their `srcDoc` on the very first paint without flashing an empty iframe or hitting the worker.
const LOCAL_HTML_CACHE_MAX = 32;
const localHtmlCache = new Map<string, Promise<string>>();
const localHtmlSync = new Map<string, string>();
const isVersionedFrameSrc = (src: string) => /(?:[?&])v=[^&]+/.test(src);

/** Clears main-thread local frame and type-asset caches (e.g. after sync blob arrival or restore). */
export function clearFrameCaches() {
  localHtmlCache.clear();
  localHtmlSync.clear();
  typeAssetCache.clear();
  typeAssetInflight.clear();
  typeAssetCacheBytes = 0;
}

function getSyncLocalHtml(src: string): string | undefined {
  const hit = localHtmlSync.get(src);
  if (hit === undefined) return undefined;
  localHtmlSync.delete(src);
  localHtmlSync.set(src, hit);
  const p = localHtmlCache.get(src);
  if (p) {
    localHtmlCache.delete(src);
    localHtmlCache.set(src, p);
  }
  return hit;
}

function setSyncLocalHtml(src: string, html: string) {
  localHtmlSync.delete(src);
  localHtmlSync.set(src, html);
  while (localHtmlSync.size > LOCAL_HTML_CACHE_MAX) {
    const oldest = localHtmlSync.keys().next().value!;
    localHtmlSync.delete(oldest);
    localHtmlCache.delete(oldest);
  }
}

function fetchLocalHtml(src: string): Promise<string> {
  const existing = localHtmlCache.get(src);
  if (existing) {
    localHtmlCache.delete(src);
    localHtmlCache.set(src, existing);
    return existing;
  }
  const versioned = isVersionedFrameSrc(src);
  const p = etudeFetch(src)
    .then(async (r) => {
      const html = await r.text();
      const cacheControl = r.headers.get("cache-control") ?? "";
      if (r.ok && versioned && !cacheControl.includes("no-cache") && !mediaPending()) {
        setSyncLocalHtml(src, html);
      } else {
        if (localHtmlCache.get(src) === p) localHtmlCache.delete(src);
        localHtmlSync.delete(src);
      }
      return html;
    })
    .catch((e) => {
      if (localHtmlCache.get(src) === p) localHtmlCache.delete(src);
      localHtmlSync.delete(src);
      throw e;
    });
  localHtmlCache.set(src, p);
  while (localHtmlCache.size > LOCAL_HTML_CACHE_MAX) {
    const oldest = localHtmlCache.keys().next().value!;
    if (oldest === src) break;
    localHtmlCache.delete(oldest);
    localHtmlSync.delete(oldest);
  }
  return p;
}

// Local (serverless) `/type-assets/...` cache on the main thread, bounded by byte budget so large
// immutable assets (3D meshes, map data, audio banks) aren't re-read from SQLite on every card.
const TYPE_ASSET_CACHE_MAX_BYTES = 32 * 1024 * 1024;
interface CachedTypeAsset {
  bytes: Uint8Array;
  contentType: string;
}
const typeAssetCache = new Map<string, CachedTypeAsset>();
const typeAssetInflight = new Map<string, Promise<{ status: number; contentType: string; bytes: Uint8Array }>>();
let typeAssetCacheBytes = 0;

function getTypeAsset(path: string): CachedTypeAsset | undefined {
  const hit = typeAssetCache.get(path);
  if (!hit) return undefined;
  typeAssetCache.delete(path);
  typeAssetCache.set(path, hit);
  return hit;
}

function setTypeAsset(path: string, entry: CachedTypeAsset) {
  const prev = typeAssetCache.get(path);
  if (prev) {
    typeAssetCacheBytes -= prev.bytes.byteLength;
    typeAssetCache.delete(path);
  }
  if (entry.bytes.byteLength > TYPE_ASSET_CACHE_MAX_BYTES) return;
  while (typeAssetCacheBytes + entry.bytes.byteLength > TYPE_ASSET_CACHE_MAX_BYTES && typeAssetCache.size > 0) {
    const oldestKey = typeAssetCache.keys().next().value!;
    const oldest = typeAssetCache.get(oldestKey)!;
    typeAssetCache.delete(oldestKey);
    typeAssetCacheBytes -= oldest.bytes.byteLength;
  }
  typeAssetCache.set(path, entry);
  typeAssetCacheBytes += entry.bytes.byteLength;
}

function deleteTypeAsset(path: string) {
  const prev = typeAssetCache.get(path);
  if (!prev) return;
  typeAssetCache.delete(path);
  typeAssetCacheBytes -= prev.bytes.byteLength;
}

function fetchTypeAsset(path: string): Promise<{ status: number; contentType: string; bytes: Uint8Array }> {
  const cached = getTypeAsset(path);
  if (cached) return Promise.resolve({ status: 200, contentType: cached.contentType, bytes: cached.bytes });
  const inflight = typeAssetInflight.get(path);
  if (inflight) return inflight;
  const p = etudeFetch(path)
    .then(async (r) => {
      const contentType = r.headers.get("content-type") ?? "";
      const bytes = new Uint8Array(await r.arrayBuffer());
      const cacheControl = r.headers.get("cache-control") ?? "";
      const hashed = /(?:[?&])h=[^&]+/.test(path);
      if (r.status === 200 && hashed && !cacheControl.includes("no-cache")) {
        setTypeAsset(path, { bytes, contentType });
      } else {
        deleteTypeAsset(path);
      }
      return { status: r.status, contentType, bytes };
    })
    .finally(() => {
      if (typeAssetInflight.get(path) === p) typeAssetInflight.delete(path);
    });
  typeAssetInflight.set(path, p);
  return p;
}

// On-demand KaTeX font stylesheet for serverless cards that actually render math (~340 KB, fetched once).
let katexFontsCache: Promise<Uint8Array> | null = null;
function fetchKatexFonts(): Promise<Uint8Array> {
  if (!katexFontsCache) {
    katexFontsCache = etudeFetch("/runtime/katex-fonts.css")
      .then(async (r) => {
        if (!r.ok) throw new Error(`KaTeX fonts aren't available (${r.status})`);
        return new Uint8Array(await r.arrayBuffer());
      })
      .catch((e) => {
        katexFontsCache = null;
        throw e;
      });
  }
  return katexFontsCache;
}

// The serverless builds' page runs only scripts carrying its nonce (src/browser/csp-boot.js), and a
// srcdoc frame inherits that policy: the frame's scripts get the nonce where the worker left this
// placeholder (src/browser/frame-local.ts, FRAME_NONCE).
// The frame is kept this much taller than what the card reports, so its content never scrolls inside it.
const FRAME_SLACK = 4;

const NONCE_PLACEHOLDER = 'nonce="%ETUDE_NONCE%"';

const THEME_VARS = [
  "--background", "--foreground", "--card", "--card-foreground", "--popover", "--popover-foreground", "--muted",
  "--muted-foreground", "--secondary", "--secondary-foreground", "--border", "--input", "--primary", "--primary-foreground",
  "--accent", "--accent-foreground", "--ring", "--destructive", "--success", "--warning", "--danger", "--highlight",
  "--again", "--hard", "--good", "--easy", "--new", "--learn", "--review", "--oru", "--radius", "--font-sans", "--font-mono",
];

function theme(phone = false, type: string | null = null, questionOnly = false) {
  const cs = getComputedStyle(document.documentElement);
  const vars: Record<string, string> = {};
  for (const v of THEME_VARS) {
    const val = cs.getPropertyValue(v).trim();
    if (val) vars[v] = val;
  }
  vars["--danger"] ||= cs.getPropertyValue("--destructive").trim();
  // Inside a card, --highlight is the card accent (pink in Snow and Night), not the app's green.
  const cardHl = cs.getPropertyValue("--card-highlight").trim();
  if (cardHl) vars["--highlight"] = cardHl;
  const scheme = pageScheme();
  if (!phone) return { scheme, vars };
  // The matte tile of the phone screens around the card: a white card has no edge on Snow's white page.
  const tile = scheme === "dark" ? vars["--card"] : vars["--muted"];
  if (tile) vars["--et-surface"] = tile;
  return { scheme, vars, extraCss: phoneCardCss(type, questionOnly) };
}

// What a card sent as its field, kept to plain strings, numbers and booleans: the card's code is anyone's.
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");
const COLOR_RE = /^(rgba?|hsla?|oklab|oklch|lab|lch|color)\([\w\s.,%/+-]+\)$/;
function cardPrompt(raw: unknown): CardPrompt | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  const kicker = str(p.kicker, 80);
  const question = str(p.question, 300);
  if (!kicker && !question) return null;
  const kickerColor = str(p.kickerColor, 80);
  return {
    kicker,
    kickerColor: COLOR_RE.test(kickerColor) ? kickerColor : "",
    question,
    bottom: typeof p.bottom === "number" && Number.isFinite(p.bottom) && p.bottom >= 0 ? p.bottom : 0,
  };
}

function dockField(raw: unknown): DockField | null {
  if (!raw || typeof raw !== "object") return null;
  const f = raw as Record<string, unknown>;
  const type = str(f.type);
  return {
    placeholder: str(f.placeholder),
    value: str(f.value, 10_000),
    type: ["text", "search", "tel", "url", "email", "number"].includes(type) ? type : "text",
    inputMode: str(f.inputMode, 20),
    autocapitalize: str(f.autocapitalize, 20),
    autocomplete: str(f.autocomplete, 40),
    spellcheck: f.spellcheck !== false,
    maxLength: typeof f.maxLength === "number" && f.maxLength > 0 ? Math.floor(f.maxLength) : null,
    label: str(f.label),
    id: typeof f.id === "number" && Number.isFinite(f.id) ? f.id : 0,
    question: str(f.question, 400),
    kicker: str(f.kicker, 80),
    // A colour the card's styles computed (rgb(), oklab(), color(srgb …)…), and nothing else: it goes into a style.
    kickerColor: COLOR_RE.test(str(f.kickerColor, 80)) ? str(f.kickerColor, 80) : "",
    picture: f.picture === true,
  };
}

/** A directly opened Study answer can take an otherwise idle page's focus before the first keystroke. */
export function canAutoFocusCardFrame(
  doc: Pick<Document, "hasFocus" | "visibilityState"> | undefined = typeof document !== "undefined" ? document : undefined,
  nav: { userActivation?: { hasBeenActive: boolean } } | undefined = typeof navigator !== "undefined" ? navigator : undefined,
  idleAnswer = false,
): boolean {
  if (!doc || doc.visibilityState === "hidden" || !doc.hasFocus()) return false;
  if (nav?.userActivation) return idleAnswer || nav.userActivation.hasBeenActive;
  return true;
}

export const CardFrame = forwardRef<CardFrameHandle, Props>(function CardFrame(props, ref) {
  // A late init, media fetch or run receipt belongs to the frame that requested it.
  return <FrameInstance key={props.frameKey} {...props} ref={ref} />;
});

const FrameInstance = forwardRef<CardFrameHandle, Props>(function FrameInstance(props, ref) {
  const { t: translate } = useI18n();
  const phone = Boolean(usePhone());
  const iframe = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(props.initialHeight ?? props.minHeight ?? 120);
  const snaps = useRef(new Map<number, (leaves: unknown[] | null) => void>());
  const [loaded, setLoaded] = useState(false);
  const latest = useRef(props);
  latest.current = props;
  const onField = useFieldOnScreen(iframe, props.frameKey);

  const post = useCallback((msg: Record<string, unknown>, transfer: Transferable[] = []) => {
    iframe.current?.contentWindow?.postMessage({ etude: 1, ...msg }, "*", transfer);
  }, []);

  // The height left on screen from the frame's top to the bottom of the window (less a margin), or null.
  const screenHeight = useCallback(() => {
    const el = iframe.current;
    if (el && document.fullscreenElement === el) return window.innerHeight;
    if (!latest.current.fitScreen || !el) return null;
    const top = latest.current.fitTop?.() ?? el.getBoundingClientRect().top + window.scrollY;
    return Math.max(200, Math.floor(window.innerHeight - top - FRAME_SLACK - (latest.current.fitMargin ?? 16)));
  }, []);
  // Sent again when the window or the page around the card changes (a banner above it, the bar below it
  // coming or going), including fullscreen changes that don't resize the window.
  useEffect(() => {
    if (!loaded) return;
    let sent: number | null | undefined;
    let wasFullscreen = false;
    const send = () => {
      const h = screenHeight();
      const fullscreen = !!iframe.current && document.fullscreenElement === iframe.current;
      if (h === sent && fullscreen === wasFullscreen) return;
      sent = h;
      wasFullscreen = fullscreen;
      post({ type: "screen", height: h, fullscreen });
    };
    send();
    if (!props.fitScreen && !props.allowFullScreen) return;
    let raf = 0;
    const soon = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(send); };
    const ro = new ResizeObserver(soon);
    ro.observe(document.body);
    document.addEventListener("fullscreenchange", soon);
    window.addEventListener("resize", soon);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("fullscreenchange", soon);
      window.removeEventListener("resize", soon);
    };
  }, [loaded, props.fitScreen, props.fitMargin, props.allowFullScreen, post, screenHeight]);

  useEffect(() => {
    const el = iframe.current;
    if (!props.allowFullScreen && el && document.fullscreenElement === el) void document.exitFullscreen();
  }, [props.allowFullScreen]);

  // With no server (the core runs in this tab), a served frame can't be loaded by URL: fetch its
  // HTML from the core and show it as srcdoc. The frame then asks for media over postMessage. (A
  // sandboxed frame loaded by URL wouldn't work offline: the service worker doesn't serve it.)
  const local = isLocal() && !props.html && !!props.src;
  const reloadKey = local && props.src && !isVersionedFrameSrc(props.src) ? props.frameKey : "";
  const syncLocalHtml = local && props.src ? getSyncLocalHtml(props.src) : undefined;
  const [fetchedLocal, setFetchedLocal] = useState<{ src: string; reloadKey: string; html: string } | null>(null);
  const localHtml =
    syncLocalHtml ??
    (local && props.src && fetchedLocal?.src === props.src && fetchedLocal.reloadKey === reloadKey ? fetchedLocal.html : null);
  useEffect(() => {
    if (!local || !props.src) return;
    const src = props.src;
    if (getSyncLocalHtml(src) !== undefined) return;
    let live = true;
    fetchLocalHtml(src)
      .then((html) => {
        if (live) setFetchedLocal({ src, reloadKey, html });
      })
      .catch((e) => {
        if (live) latest.current.onError?.(String(e?.message ?? e));
      });
    return () => {
      live = false;
    };
  }, [local, props.src, reloadKey]);

  // With a server, unsaved HTML (type editor, Market previews) is posted once and loaded by URL:
  // a srcdoc frame inherits the app page's Content-Security-Policy, which blocks a card's inline code.
  const served = !isLocal() && props.html !== undefined;
  const [docUrl, setDocUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!served) return;
    let live = true;
    setDocUrl(null);
    api
      .frameDoc(props.html!)
      .then((j) => live && setDocUrl(j.url))
      .catch((e) => { if (live) latest.current.onError?.(String(e?.message ?? e)); });
    return () => {
      live = false;
    };
  }, [served, props.html, props.frameKey]);

  useImperativeHandle(ref, () => ({
    collect: (anyway) => post({ type: "collect", anyway: anyway === true }),
    showResult: (result, opts) => post({ type: "result", result, morph: opts?.morph }),
    focus: () => {
      iframe.current?.focus({ preventScroll: true });
      post({ type: "focus" });
    },
    snapshot: () => new Promise((resolve) => {
      const req = Math.random();
      const done = (leaves: unknown[] | null) => { snaps.current.delete(req); resolve(leaves); };
      snaps.current.set(req, done);
      post({ type: "snapshot", req });
      setTimeout(() => done(null), 200);
    }),
    dockInput: (value) => post({ type: "dock-input", value }),
    // The card's content is the frame's height less the 4px the frame adds to it (see "size").
    stage: (height) => post({ type: "dock-stage", height: height === null ? null : Math.max(0, height - 4) }),
    frameElement: () => iframe.current,
    playAudio: (opts) => post({ type: "audio", action: "play", ...(opts?.scope ? { scope: opts.scope } : {}), ...(opts?.skipSrcs ? { skipSrcs: opts.skipSrcs } : {}) }),
    stopAudio: () => post({ type: "audio", action: "stop" }),
  }), [post]);

  useEffect(() => {
    setLoaded(false);
    let midiUnsub: (() => void) | null = null;
    let deckEventsSent = 0;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== iframe.current?.contentWindow) return;
      const msg = e.data;
      if (!msg || msg.etude !== 1) return;
      const p = latest.current;
      switch (msg.type) {
        case "loaded":
          prefsFor(typeOfSrc(p.src))
            .catch(() => ({}))
            .then((prefs) => {
              if (e.source !== iframe.current?.contentWindow) return;
              const p = latest.current;
              const i18n = cardStrings();
              post({ type: "init", view: p.view, mode: p.mode ?? "answer", answer: p.answer ?? null, result: p.result ?? null, progress: p.progress ?? null, theme: theme(phone, typeOfSrc(p.src), p.questionOnly), locale: i18n.locale, strings: i18n.strings, stringLocales: i18n.stringLocales, screen: { height: screenHeight(), canFullscreen: !!p.allowFullScreen && document.fullscreenEnabled }, prefs, morphFrom: p.morphFrom ?? null, mediaPending: mediaPending(), focus: p.autoFocus !== false && canAutoFocusCardFrame(), dock: p.dock === true });
            });
          break;
        case "record": {
          const req = msg.req;
          if (!p.onRecord) {
            post({ type: "record-result", req, ok: false, error: "recording runs is not available here" });
            break;
          }
          p.onRecord(msg.answer, typeof msg.durationMs === "number" ? msg.durationMs : undefined)
            .then((result) => post({ type: "record-result", req, ok: true, result }))
            .catch((err) => post({ type: "record-result", req, ok: false, error: String(err?.message ?? err) }));
          break;
        }
        case "set-pref": {
          // Previews of unsaved types (raw HTML) have nowhere to keep preferences.
          const type = typeOfSrc(p.src);
          if (!type || typeof msg.key !== "string") break;
          const saved = api.setTypePref(type, msg.key, msg.value ?? null);
          const next = saved.catch(() => {
            if (prefCache.get(type) === next) prefCache.delete(type);
            return prefsFor(type);
          });
          keepPrefs(type, next);
          saved.catch((e) => p.onError?.(t("study.frame.savePrefError", { error: String(e?.message ?? e) })));
          break;
        }
        case "mounted": {
          setLoaded(true);
          p.onMounted?.();
          const idleAnswer = p.autoFocus === true && document.activeElement === document.body;
          if ((p.mode ?? "answer") === "answer" && p.autoFocus !== false && canAutoFocusCardFrame(document, navigator, idleAnswer)) {
            // The card's field is placed on screen by onField, not by the frame scrolling into view.
            iframe.current?.focus({ preventScroll: true });
            post({ type: "focus" });
          }
          break;
        }
        case "audio-srcs":
          if (Array.isArray(msg.srcs)) p.onAudioSrcs?.(msg.srcs.filter((s: unknown): s is string => typeof s === "string"));
          break;
        case "size":
          if (typeof msg.height === "number") {
            const h = Math.max(p.minHeight ?? 60, Math.min(msg.height + FRAME_SLACK, 6000));
            setHeight(h);
            p.onSize?.(h);
          }
          break;
        case "morph":
          p.onMorph?.(!!msg.leaving);
          break;
        case "snapshot":
          snaps.current.get(msg.req)?.(Array.isArray(msg.leaves) ? msg.leaves : null);
          break;
        case "submit":
          p.onSubmit?.(msg.answer);
          break;
        case "field":
          onField(msg);
          break;
        case "ready-state":
          p.onReady?.(!!msg.ready);
          break;
        case "dock":
          p.onDock?.(dockField(msg.field));
          break;
        case "prompt":
          p.onPrompt?.(cardPrompt(msg.prompt));
          break;
        case "key":
          p.onKey?.(String(msg.key));
          break;
        case "fullscreen": {
          const el = iframe.current;
          if (!p.allowFullScreen || !el || !document.fullscreenEnabled) break;
          // Electron grants fullscreen to the app window only. A click in the frame activates its parent too.
          if (msg.active === true && !document.fullscreenElement && navigator.userActivation?.isActive) {
            el.requestFullscreen().catch((err) => p.onError?.(String(err)));
          } else if (msg.active === false && document.fullscreenElement === el) {
            document.exitFullscreen().catch((err) => p.onError?.(String(err)));
          }
          break;
        }
        case "leave-focus":
          p.onLeaveFocus?.();
          break;
        case "report-problem":
          p.onReportProblem?.(msg.kind === "translation" || msg.kind === "bug" ? msg.kind : "content");
          break;
        case "track": {
          if (deckEventsSent >= 30) break;
          const action = typeof msg.action === "string" ? msg.action.trim().toLowerCase() : "";
          if (!action || !/^[a-z0-9][a-z0-9_.:/-]{0,63}$/.test(action)) break;
          deckEventsSent++;
          const rawProps = msg.props && typeof msg.props === "object" && !Array.isArray(msg.props) ? (msg.props as Record<string, unknown>) : undefined;
          trackEvent("deck.event", { target: action, deckName: p.deckName, props: rawProps });
          break;
        }
        case "midi-connect": {
          const req = msg.req;
          if (!midiUnsub) {
            midiUnsub = subscribeMidi({
              onState: (s) => post({ type: "midi-state", ...s }),
              onMessage: (data, input) => post({ type: "midi-message", data, input }),
            });
          }
          void connectMidi().then((s) => post({ type: "midi-state", req, ...s }));
          break;
        }
        case "midi-disconnect":
          midiUnsub?.();
          midiUnsub = null;
          break;
        case "error":
          p.onError?.(String(msg.message));
          break;
        case "get": {
          // Local mode only: the frame wants the bytes of a media file or a type asset.
          const req = msg.req;
          let path = "";
          try {
            const u = new URL(String(msg.url), location.href);
            path = u.pathname + u.search;
          } catch {}
          // The editor kit is one of the app's own files, next to its assets/ (see build:browser).
          if (isLocal() && path === "/runtime/kit/kit.js") {
            fetch(new URL(KIT, import.meta.url))
              .then(async (r) => {
                const body = await r.arrayBuffer();
                post({ type: "bytes", req, status: r.status, contentType: "text/javascript", body }, [body]);
              })
              .catch((e) => post({ type: "bytes", req, error: String(e?.message ?? e) }));
            break;
          }
          // KaTeX's embedded woff2 fonts, served lazily from a session cache when a card renders math.
          if (isLocal() && path === "/runtime/katex-fonts.css") {
            fetchKatexFonts()
              .then((bytes) => {
                const body = bytes.slice().buffer as ArrayBuffer;
                post({ type: "bytes", req, status: 200, contentType: "text/css; charset=utf-8", body }, [body]);
              })
              .catch((e) => post({ type: "bytes", req, error: String(e?.message ?? e) }));
            break;
          }
          if (!isLocal() || !/^\/(media|type-assets)\//.test(path)) {
            post({ type: "bytes", req, error: "not allowed" });
            break;
          }
          // A card reads its own type's assets, not another type's (an unsaved preview has no type to hold it to).
          const assetType = /^\/type-assets\/([^/?#]+)\//.exec(path)?.[1];
          const own = typeOfSrc(p.src);
          if (assetType && own && safeDecodeURIComponent(assetType) !== own) {
            post({ type: "bytes", req, error: "not allowed" });
            break;
          }
          if (path.startsWith("/type-assets/")) {
            fetchTypeAsset(path)
              .then(({ status, contentType, bytes }) => {
                // Slice a fresh ArrayBuffer because transfer detaches the buffer we pass to postMessage.
                const body = bytes.slice().buffer as ArrayBuffer;
                post({ type: "bytes", req, status, contentType, body }, [body]);
              })
              .catch((e) => post({ type: "bytes", req, error: String(e?.message ?? e) }));
            break;
          }
          etudeFetch(path)
            .then(async (r) => {
              const body = await r.arrayBuffer();
              post({ type: "bytes", req, status: r.status, contentType: r.headers.get("content-type") ?? "", body }, [body]);
            })
            .catch((e) => post({ type: "bytes", req, error: String(e?.message ?? e) }));
          break;
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => {
      midiUnsub?.();
      midiUnsub = null;
      window.removeEventListener("message", onMessage);
    };
  }, [props.frameKey, post, onField, phone]);

  const source = served ? undefined : props.html ?? (local ? localHtml : undefined);
  const nonce = (globalThis as { __etudeFrameNonce?: string }).__etudeFrameNonce ?? "";
  const srcDoc = useMemo(() => {
    const stamped = source?.replaceAll(NONCE_PLACEHOLDER, `nonce="${nonce}"`);
    if (!stamped || !phone) return stamped;
    const styleTag = `<style id="etude-phone-typo">${phoneCardCss(typeOfSrc(props.src), props.questionOnly)}</style>`;
    const headEnd = stamped.lastIndexOf("</head>");
    return headEnd >= 0 ? `${stamped.slice(0, headEnd)}${styleTag}${stamped.slice(headEnd)}` : `${styleTag}${stamped}`;
  }, [source, nonce, phone, props.src, props.questionOnly]);

  // A theme change (or a live preview in Settings) restyles cards already on screen.
  const scheme = useScheme();
  const questionOnly = props.questionOnly === true;
  useEffect(() => {
    const onTheme = () => post({ type: "theme", theme: theme(phone, typeOfSrc(latest.current.src), questionOnly) });
    window.addEventListener(THEME_EVENT, onTheme);
    return () => window.removeEventListener(THEME_EVENT, onTheme);
  }, [post, phone, questionOnly]);
  useEffect(() => {
    const onLocale = () => {
      const i18n = cardStrings();
      post({ type: "locale", locale: i18n.locale, strings: i18n.strings, stringLocales: i18n.stringLocales });
    };
    window.addEventListener(I18N_EVENT, onLocale);
    return () => window.removeEventListener(I18N_EVENT, onLocale);
  }, [post]);
  // Media files from another device arrived: the card asks again for the images and sounds it lacked. While
  // files are on their way, a missing image shows that instead of a broken one.
  useEffect(() => {
    const onMedia = () => {
      clearFrameCaches();
      post({ type: "media" });
    };
    const onState = () => post({ type: "media-state", pending: mediaPending() });
    const onSync = () => {
      localHtmlCache.clear();
      localHtmlSync.clear();
    };
    window.addEventListener(MEDIA_EVENT, onMedia);
    window.addEventListener(MEDIA_STATE_EVENT, onState);
    window.addEventListener(SYNC_RECEIVED_EVENT, onSync);
    return () => {
      window.removeEventListener(MEDIA_EVENT, onMedia);
      window.removeEventListener(MEDIA_STATE_EVENT, onState);
      window.removeEventListener(SYNC_RECEIVED_EVENT, onSync);
    };
  }, [post]);

  return (
    <iframe
      ref={iframe}
      title={translate("study.frame.title")}
      sandbox="allow-scripts"
      src={served ? (docUrl ?? undefined) : props.html !== undefined || local ? undefined : props.src}
      // Leave the initial about:blank in place until the offline HTML arrives.
      // Replacing an empty srcdoc would consume a Back press in the parent page.
      srcDoc={srcDoc}
      // No opacity fade: on macOS WebKit the faded-in card frame could stop painting.
      className={cn("block w-full border-0 bg-transparent", props.className)}
      style={{ height, colorScheme: scheme }}
    />
  );
});
