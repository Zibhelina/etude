// What a reply in Ask shows besides text. The agent writes plain text; marks in it become widgets, charts,
// flashcards, note blocks, stickers and media (pictures, a voice player, video, PDFs). The server's side of
// this, and the words the agent is told, are in src/core/agent-show.ts.
import { createContext, memo, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BookOpen, Check, FileText, Loader2, PanelRight, Pause, Pencil, Play, SquarePen, X } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { HtmlFrame, PdfDocument } from "@/editor/note-embed";
import { NoteEditor, type NoteEditorHandle } from "@/editor/note-editor";
import { docToMarkdown, markdownToDoc } from "../../../src/core/notes-md.ts";
import { apiToken, etudeFetch } from "@/lib/transport";
import { safeJsonParse } from "@/lib/http";
import { EtudeImg, useEtudeSrc } from "@/lib/local-url";
import { navigate, withBase } from "@/lib/router";
import { cssZoom } from "@/lib/pane-zoom";
import { api, type LocalFolder, type NoteDoc } from "@/lib/api";
import { answerSpec, chartSpec, chartTicks, isLocalPath, localFileLinks, PALETTE, richSegments, shownFileName, type Seg } from "@/lib/agent-rich";
import { IN_CARD_FLATTEN_CSS, widgetLookCss } from "./widget-ui-kit";

export { richSegments };
import { cn } from "@/lib/utils";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";
import { toast } from "sonner";
import { currentLocale, fmtFixedPercent, fmtNumber as formatNumber, t as translate, useI18n } from "@/lib/i18n";
import { isPhone } from "@/lib/device";
import { haptic } from "@/lib/haptics";

/** Where the reply is: its chat (for files it names) and how a widget talks back. */
export interface RichHost {
  conv: string;
  /** The saved reply, so a file it showed comes from the copy kept with it. */
  message?: number;
  /** A widget or a finished card session sends this as the user's next message. */
  send?(text: string): void;
  /** True when this chat is docked inside the full-screen Etudex room rather than the right-side sidebar. */
  docked?: boolean;
}

export const RichContext = createContext<RichHost>({ conv: "" });

// ------------------------------------------------------------------ files

/** The address a reply's file loads from. */
export function shownUrl(host: RichHost, src: string): string {
  if (!isLocalPath(src)) return src;
  const token = apiToken();
  return `/api/agent/conversations/${host.conv}/shown?path=${encodeURIComponent(src)}${host.message ? `&m=${host.message}` : ""}${token ? `&token=${encodeURIComponent(token)}` : ""}`;
}

type MediaKind = "image" | "audio" | "video" | "pdf" | "html" | "file";
const KINDS: [MediaKind, RegExp][] = [
  ["image", /\.(png|jpe?g|webp|gif|avif|svg)$/i],
  ["audio", /\.(mp3|wav|ogg|oga|opus|m4a|aac|flac)$/i],
  ["video", /\.(mp4|webm|mov)$/i],
  ["pdf", /\.pdf$/i],
  ["html", /\.html?$/i],
];

function mediaKind(src: string): MediaKind {
  const path = src.split(/[?#]/)[0];
  for (const [k, re] of KINDS) if (re.test(path)) return k;
  // A web picture often has no extension in its address.
  return /^(https?:|data:image\/)/.test(src) ? "image" : "file";
}

const fileName = shownFileName;

/** Markdown inside a reply: pictures written as local paths load through the chat. */
function localImages(text: string, host: RichHost): string {
  return text.replace(/(!\[[^\]]*\]\()<?([^)\s>]+)>?/g, (all, open: string, src: string) => (isLocalPath(src) ? `${open}${shownUrl(host, src)}` : all));
}

// ------------------------------------------------------------------ the pieces

export function Zoom({ open = true, src, alt, onClose }: { open?: boolean; src: string; alt: string; onClose(): void }) {
  const { t } = useI18n();
  const presence = usePresence(open, EXIT_MS.modal);
  const shown = useRetainedValue(open ? { src, alt } : null, presence.mounted);
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [open, onClose]);
  if (!presence.mounted || !shown) return null;
  // On the page itself: the chat panel slides with a transform, which would pin a fixed layer inside it.
  return createPortal(
    <div
      role="dialog"
      data-state={presence.state}
      data-closing={presence.closing ? "" : undefined}
      aria-hidden={presence.closing || undefined}
      inert={presence.closing || undefined}
      aria-label={shown.alt || t("agent.rich.pictureAria")}
      className="et-modal-scrim fixed inset-0 z-[80] flex items-center justify-center overflow-hidden bg-black/80 p-6"
      onClick={(e) => (e.stopPropagation(), onClose())}
    >
      <EtudeImg
        src={shown.src}
        alt={shown.alt}
        onAnimationEnd={presence.onAnimationEnd}
        className="et-modal-box max-h-[calc(100dvh-3rem)] max-w-[calc(100vw-3rem)] min-h-0 min-w-0 rounded-lg object-contain"
      />
      <button type="button" aria-label={t("agent.close")} className="absolute top-4 right-4 grid size-9 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20">
        <X className="size-4" />
      </button>
    </div>,
    document.body,
  );
}

function Picture({ src, alt, sticker = false }: { src: string; alt: string; sticker?: boolean }) {
  const { t } = useI18n();
  const [zoom, setZoom] = useState(false);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    setGone(false);
  }, [src]);
  if (gone) return <Missing name={alt || fileName(src)} />;
  if (sticker) return <EtudeImg src={src} alt={alt} draggable={false} onError={() => setGone(true)} className="achat-sticker" />;
  return (
    <>
      <button type="button" className="achat-picture" onClick={() => setZoom(true)} aria-label={alt ? t("agent.rich.openNamedAria", { name: alt }) : t("agent.rich.openPictureAria")}>
        <EtudeImg src={src} alt={alt} onError={() => setGone(true)} />
      </button>
      <Zoom open={zoom} src={src} alt={alt} onClose={() => setZoom(false)} />
    </>
  );
}

function Missing({ name }: { name: string }) {
  const { t } = useI18n();
  return (
    <div className="achat-file text-muted-foreground">
      <FileText className="size-4 shrink-0" />
      <span className="truncate">{name}</span>
      <span className="shrink-0 text-xs">{t("agent.rich.missingFile")}</span>
    </div>
  );
}

const clock = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00");
const SPEEDS = [1, 1.5, 2];

/** The same bars every time for one file, so a voice note keeps its shape. */
function bars(seed: string, n: number): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    h = Math.imul(h ^ (h >>> 13), 1274126177) + i;
    const r = ((h >>> 0) % 1000) / 1000;
    // Louder in the middle of phrases, like speech.
    out.push(0.25 + 0.75 * r * (0.55 + 0.45 * Math.sin((i / n) * Math.PI * 5 + (seed.length % 7))) ** 2 + 0.05);
  }
  return out.map((v) => Math.max(0.16, Math.min(1, v)));
}

export const VoicePlayer = memo(function VoicePlayer({ src, name }: { src: string; name: string }) {
  const { t } = useI18n();
  const url = useEtudeSrc(src);
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [len, setLen] = useState(NaN);
  const [speed, setSpeed] = useState(1);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    setGone(false);
  }, [src]);
  const shape = useMemo(() => bars(src, 44), [src]);
  if (gone) return <Missing name={name} />;
  const frac = len > 0 ? Math.min(1, at / len) : 0;
  const seek = (e: React.PointerEvent<HTMLDivElement>) => {
    const a = audio.current;
    if (!a || !(len > 0)) return;
    const r = e.currentTarget.getBoundingClientRect();
    a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * len;
    setAt(a.currentTime);
  };
  return (
    <div className="achat-voice" data-agent-voice>
      <audio
        ref={audio}
        src={url}
        preload="metadata"
        onLoadedMetadata={(e) => setLen(e.currentTarget.duration)}
        onDurationChange={(e) => setLen(e.currentTarget.duration)}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => (setPlaying(false), setAt(0))}
        onError={() => setGone(true)}
      />
      <button type="button" aria-label={playing ? t("agent.rich.pauseAria") : t("agent.rich.playAria")} className="achat-voice-play" onClick={() => (playing ? audio.current?.pause() : void audio.current?.play().catch(() => {}))}>
        {playing ? <Pause className="size-4 fill-current" /> : <Play className="ml-0.5 size-4 fill-current" />}
      </button>
      <div className="achat-voice-wave" role="slider" aria-label={t("agent.rich.positionAria")} aria-valuemin={0} aria-valuemax={Math.round(len) || 0} aria-valuenow={Math.round(at)} tabIndex={0} onPointerDown={seek} onPointerMove={(e) => e.buttons === 1 && seek(e)} onKeyDown={(e) => {
        const a = audio.current;
        if (!a) return;
        if (e.key === "ArrowRight") a.currentTime = Math.min(len || 0, a.currentTime + 5);
        if (e.key === "ArrowLeft") a.currentTime = Math.max(0, a.currentTime - 5);
      }}>
        {shape.map((v, i) => (
          <i key={i} style={{ height: `${Math.round(v * 100)}%` }} className={(i + 0.5) / shape.length <= frac ? "is-on" : undefined} />
        ))}
      </div>
      <span className="achat-voice-time">{clock(playing || at > 0 ? at : len)}</span>
      <button
        type="button"
        className="achat-voice-speed"
        aria-label={t("agent.rich.speedAria")}
        onClick={() => {
          const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
          setSpeed(next);
          if (audio.current) audio.current.playbackRate = next;
        }}
      >
        {speed}×
      </button>
    </div>
  );
});

function Video({ src }: { src: string }) {
  const url = useEtudeSrc(src);
  return <video src={url} controls playsInline preload="metadata" className="achat-video" />;
}

function Pdf({ src, name }: { src: string; name: string }) {
  return (
    <div className="achat-card achat-pdf">
      <div className="achat-card-head">
        <FileText className="size-3.5" />
        <span className="truncate">{name}</span>
      </div>
      <PdfDocument url={src} name={name} className="h-[420px]" />
    </div>
  );
}

function FileLink({ src, name }: { src: string; name: string }) {
  return (
    <a href={src} target="_blank" rel="noopener noreferrer" className="achat-file">
      <FileText className="size-4 shrink-0 text-muted-foreground" />
      <span className="truncate">{name}</span>
    </a>
  );
}

// The frame a widget runs in speaks to the chat through etude.send (and hermes.send, so a widget written for
// Lotus works as it is), and automatically loads Etude's native Widget UI Kit (.ew-* classes, Computer Modern
// math fonts, and flat zero-specificity base controls).
const BRIDGE_SCRIPT = `<script>(()=>{const send=t=>{if(navigator.userActivation&&!navigator.userActivation.isActive)return;parent.postMessage({etudeEmbed:1,send:String(t)},"*")};window.etude=Object.assign(window.etude||{},{send});window.hermes=Object.assign(window.hermes||{},{send});addEventListener("click",e=>{const el=e.target&&e.target.closest&&e.target.closest("[data-etude-send],[data-hermes-send]");if(el)send(el.getAttribute("data-etude-send")||el.getAttribute("data-hermes-send"))})})()</script>`;

function useSend() {
  const host = useContext(RichContext);
  return (t: unknown) => {
    const text = String(t ?? "").trim();
    if (text) host.send?.(text.slice(0, 8000));
  };
}

/** Without a card (`bare`): no box, no padding of its own, the chat's background showing through.
 *  Inside a card (`!bare`): flatten inner `.ew-surface` cards so nested card-in-a-card borders never appear. */
const BARE = `<style>body{padding:0}</style>`;

function widgetBridge(bare: boolean, allowSend = true): string {
  return widgetLookCss() + (allowSend ? BRIDGE_SCRIPT : "") + (bare ? BARE : IN_CARD_FLATTEN_CSS);
}

const DECLARATIVE_SPEC_KINDS = new Set([
  "tree",
  "graph",
  "plane",
  "trace",
  "plot",
  "surface3d",
  "equation",
  "manim",
]);
const MANIM_SPEC_KINDS = new Set(["plane", "surface3d", "equation", "manim"]);

function escapeInlineScript(s: string): string {
  return s.replace(/<\/script/gi, "<\\/script");
}

function escapeInlineJson(s: string): string {
  return s.replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

let runtimeModulePromise: Promise<string> | null = null;
function loadEtudeWidgetsRuntime(): Promise<string> {
  if (!runtimeModulePromise) {
    runtimeModulePromise = import("../lib/etude-widgets-runtime")
      .then((m) => m.ETUDE_WIDGETS_RUNTIME_JS)
      .catch((err) => {
        runtimeModulePromise = null;
        throw err;
      });
  }
  return runtimeModulePromise;
}

let manimRuntimePromise: Promise<string> | null = null;
function loadEtudeManimRuntime(): Promise<string> {
  if (!manimRuntimePromise) {
    const url = withBase("/etude-widgets/manim-runtime.js");
    manimRuntimePromise = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} loading Manim runtime`);
        return res.text();
      })
      .catch((err) => {
        manimRuntimePromise = null;
        throw err;
      });
  }
  return manimRuntimePromise;
}

/** Lazy-loaded renderer for model-agnostic declarative JSON widget specs (`kind: tree | graph | plane | trace | plot | surface3d | equation | manim`). */
function SpecWidget({ spec, height, bare = true }: { spec: Record<string, unknown>; height?: number; bare?: boolean }) {
  const kind = typeof spec.kind === "string" ? spec.kind : "";
  const wantsManim = MANIM_SPEC_KINDS.has(kind);
  const [loaded, setLoaded] = useState<{ js: string; engine: "manim" | "base" } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoaded(null);
    setLoadError(null);

    if (wantsManim) {
      loadEtudeManimRuntime()
        .then((js) => {
          if (alive) setLoaded({ js, engine: "manim" });
        })
        .catch((err) => {
          if (!alive) return;
          if (kind === "plane") {
            loadEtudeWidgetsRuntime()
              .then((js) => {
                if (alive) setLoaded({ js, engine: "base" });
              })
              .catch((e2) => {
                if (alive) setLoadError(e2 instanceof Error ? e2.message : String(e2));
              });
          } else {
            setLoadError(err instanceof Error ? err.message : String(err));
          }
        });
    } else {
      loadEtudeWidgetsRuntime()
        .then((js) => {
          if (alive) setLoaded({ js, engine: "base" });
        })
        .catch((err) => {
          if (alive) setLoadError(err instanceof Error ? err.message : String(err));
        });
    }

    return () => {
      alive = false;
    };
  }, [kind, wantsManim]);

  const html = useMemo(() => {
    if (loadError) {
      const safeErr = loadError.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div class="ew-frame"><div class="ew-error">Widget runtime error: ${safeErr}</div></div></body></html>`;
    }
    if (!loaded) return null;
    const payload = escapeInlineJson(JSON.stringify(spec));
    const safeRuntime = escapeInlineScript(loaded.js);
    const runtimeGlobal = loaded.engine === "manim" ? "EtudeManimWidgets" : "EtudeWidgets";
    const mountCall = `if(!window.${runtimeGlobal})throw new Error("${runtimeGlobal} failed to initialize");window.${runtimeGlobal}.mount(document.getElementById("ew-spec-root"),${payload})`;
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="ew-spec-root"></div><script>${safeRuntime}</script><script>(()=>{try{${mountCall};}catch(e){var d=document.getElementById("ew-spec-root");if(d){d.className="ew-frame";d.textContent="Widget render error: "+(e&&e.message?e.message:String(e));}}})()</script></body></html>`;
  }, [loaded, loadError, spec]);

  if (!html) return <Pending what="widget" />;
  return <HtmlWidget html={html} height={height} bare={bare} />;
}

/** Host-side gate for widget postMessage `send` requests: requires user activation / recent widget interaction + cooldown. */
export function canWidgetAutoSend(opts: {
  now: number;
  mountedAt: number;
  lastInteractAt: number;
  lastSentAt: number;
  userActivationActive: boolean;
  frameFocused: boolean;
}): boolean {
  const recentlyInteracted = opts.lastInteractAt > 0 && opts.now - opts.lastInteractAt <= 5_000;
  const activated = recentlyInteracted || (opts.userActivationActive && (opts.frameFocused || opts.now - opts.mountedAt >= 1_500));
  if (!activated) return false;
  if (opts.lastSentAt > 0 && opts.now - opts.lastSentAt < 1_000) return false;
  return true;
}

function HtmlWidget({ html, height, bare = false, allowSend = true }: { html: string; height?: number; bare?: boolean; allowSend?: boolean }) {
  const { t } = useI18n();
  const send = useSend();
  const head = useMemo(() => widgetBridge(bare, allowSend), [bare, allowSend]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const mountedAtRef = useRef(Date.now());
  const lastInteractRef = useRef(0);
  const lastSentRef = useRef(0);

  // Clicking inside a sandboxed iframe focuses the iframe and blurs the host window; record that as a widget interaction.
  useEffect(() => {
    if (!allowSend) return;
    const onBlur = () => {
      if (wrapRef.current && document.activeElement && wrapRef.current.contains(document.activeElement)) {
        lastInteractRef.current = Date.now();
      }
    };
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [allowSend]);

  const handleMessage = allowSend
    ? (d: Record<string, unknown>) => {
        if (!("send" in d)) return;
        const now = Date.now();
        const frameFocused = Boolean(wrapRef.current && document.activeElement && wrapRef.current.contains(document.activeElement));
        const userActivationActive =
          typeof navigator !== "undefined" && "userActivation" in navigator && navigator.userActivation
            ? Boolean(navigator.userActivation.isActive)
            : frameFocused;
        if (
          !canWidgetAutoSend({
            now,
            mountedAt: mountedAtRef.current,
            lastInteractAt: lastInteractRef.current,
            lastSentAt: lastSentRef.current,
            userActivationActive,
            frameFocused,
          })
        ) {
          return;
        }
        lastSentRef.current = now;
        send(d.send);
      }
    : undefined;

  return (
    <div
      ref={wrapRef}
      className={bare ? "achat-bare" : "achat-card"}
      data-agent-widget
      onPointerDownCapture={allowSend ? () => { lastInteractRef.current = Date.now(); } : undefined}
      onKeyDownCapture={allowSend ? () => { lastInteractRef.current = Date.now(); } : undefined}
    >
      {/* Keep the reply visible while the sandbox document is in transit. The frame still
          gets its real width and height to measure against, without pushing text offscreen. */}
      {!ready && <Pending what="widget" />}
      <div className={ready ? undefined : "h-0 overflow-hidden invisible"} onLoadCapture={() => setReady(true)}>
        <HtmlFrame html={html} height={height ?? null} title={t("agent.rich.widgetTitle")} head={head} onMessage={handleMessage} onSize={() => setReady(true)} />
      </div>
    </div>
  );
}

const fileHtmlCache = new Map<string, string>();
function cacheFileHtml(src: string, html: string) {
  fileHtmlCache.delete(src);
  fileHtmlCache.set(src, html);
  while (fileHtmlCache.size > 60) fileHtmlCache.delete(fileHtmlCache.keys().next().value!);
}

function FileWidget({ src, height, bare = false, allowSend = false }: { src: string; height?: number; bare?: boolean; allowSend?: boolean }) {
  const [html, setHtml] = useState<string | null>(() => fileHtmlCache.get(src) ?? null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let on = true;
    const cached = fileHtmlCache.get(src) ?? null;
    setErr(false);
    setHtml(cached);
    etudeFetch(src)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((t) => {
        cacheFileHtml(src, t);
        if (on && t !== cached) setHtml(t);
      })
      .catch(() => on && !cached && setErr(true));
    return () => {
      on = false;
    };
  }, [src]);
  if (err) return <Missing name={fileName(src)} />;
  if (html == null) return <Pending what="widget" />;
  return <HtmlWidget html={html} height={height} bare={bare} allowSend={allowSend} />;
}

/** A page from somewhere else (or Etude's own /embed). It can size itself and send a summary the way Lotus widgets do. */
function UrlWidget({ url, height, bare = false }: { url: string; height?: number; bare?: boolean }) {
  const { t } = useI18n();
  const send = useSend();
  const sendRef = useRef(send);
  sendRef.current = send;
  const frame = useRef<HTMLIFrameElement>(null);
  const [h, setH] = useState(height ?? 360);
  const own = url.startsWith("/");
  const lastSent = useRef(0);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const d = e.data;
      if (d?.lotus === 1 && d.type === "resize" && typeof d.height === "number" && d.height > 0 && d.view !== 0) setH(Math.max(80, Math.min(1400, d.height)));
      else if (d?.lotus === 1 && d.type === "submit" && typeof d.text === "string") {
        if (own) {
          if (e.origin !== location.origin) return;
        } else {
          const now = Date.now();
          if (document.activeElement !== frame.current || !navigator.userActivation?.isActive || now - lastSent.current < 1000) return;
          lastSent.current = now;
        }
        sendRef.current(d.text);
      }
      else if (d?.etudeEmbed === 1 && typeof d.height === "number" && d.height > 0 && d.view !== 0) setH(Math.max(80, Math.min(1400, d.height)));
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, [own]);
  // Only Etude's own /embed route runs as the app (normalized via URL to stop /embed/../settings traversal).
  // External URLs must be http(s) and must never share the app's origin when allow-same-origin is granted.
  let safeUrl: string | null = null;
  let sameOriginEmbed = false;
  try {
    const parsed = new URL(url, location.origin);
    if (own) {
      if (parsed.origin === location.origin && (parsed.pathname === "/embed" || parsed.pathname.startsWith("/embed/"))) {
        safeUrl = withBase(parsed.pathname + parsed.search + parsed.hash);
        sameOriginEmbed = true;
      }
    } else if ((parsed.protocol === "https:" || parsed.protocol === "http:") && parsed.origin !== location.origin) {
      safeUrl = parsed.href;
    }
  } catch {
    return null;
  }
  if (!safeUrl) return null;
  return (
    <div className={bare ? "achat-bare" : "achat-card"} data-agent-widget>
      <iframe ref={frame} src={safeUrl} title={t("agent.rich.widgetTitle")} className="block w-full border-0" style={{ height: h }} {...(sameOriginEmbed ? {} : { sandbox: "allow-scripts allow-same-origin allow-forms allow-popups", referrerPolicy: "no-referrer" as const })} />
    </div>
  );
}

/** A widget sits on the chat with no card unless asked for one (`"frame": "card"`, or ```widget card).
 *  A page from another site keeps its card: it brings its own background. */
function Widget({ body, bare = true }: { body: string; bare?: boolean }) {
  // Don't start every sandbox (and file download) in history at once. Observe
  // after the initial scroll to the tail; once mounted, keep its state intact.
  const placeholder = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = placeholder.current;
    if (!el) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        setMounted(true);
      }
    }, { root: el.closest("[data-agent-scroll]"), rootMargin: "240px 0px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  if (!mounted) return <div ref={placeholder}><Pending what="widget" /></div>;
  return <WidgetContent body={body} bare={bare} />;
}

function WidgetContent({ body, bare }: { body: string; bare: boolean }) {
  const host = useContext(RichContext);
  const t = body.trim();
  if (t.startsWith("{")) {
    try {
      const j = JSON.parse(t) as Record<string, unknown> & { url?: string; file?: string; html?: string; height?: number; frame?: string; seamless?: boolean; kind?: string };
      const height = typeof j.height === "number" && j.height > 0 ? j.height : undefined;
      const asked = j.frame === "card" || j.seamless === false ? false : j.frame === "none" || j.seamless === true ? true : null;
      const b = asked ?? (typeof j.url === "string" && !j.file && !j.html ? false : bare);
      // Declarative specs use `height` for the inner stage/canvas, not the total iframe height;
      // let HtmlFrame auto-size to the full rendered widget so sliders/captions never clip or scroll.
      if (typeof j.kind === "string" && DECLARATIVE_SPEC_KINDS.has(j.kind)) return <SpecWidget spec={j} bare={asked ?? true} />;
      if (typeof j.html === "string") return <HtmlWidget html={j.html} height={height} bare={b} />;
      if (typeof j.file === "string" && isLocalPath(j.file)) return <FileWidget src={shownUrl(host, j.file)} height={height} bare={b} allowSend />;
      if (typeof j.url === "string") return <UrlWidget url={j.url} height={height} bare={b} />;
    } catch {}
  }
  return <HtmlWidget html={body} bare={bare} />;
}

function Cards({ attrs }: { attrs: Record<string, string> }) {
  const { t } = useI18n();
  const p = new URLSearchParams();
  if (attrs.id) p.set("card", attrs.id);
  else if (attrs.q) p.set("q", attrs.q);
  else p.set("deck", attrs.deck);
  if (!attrs.id) p.set("n", String(Math.max(1, Math.min(50, Number(attrs.n) || 5))));
  p.set("title", attrs.title || (attrs.deck ? attrs.deck.split("::").pop()! : attrs.q || t("agent.rich.cardTitle")));
  p.set("host", "note");
  return <UrlWidget url={`/embed?${p}`} height={220} />;
}

const NO_LINKS = { pages: () => [], create: () => Promise.reject(new Error("read only")), open: (id: string) => navigate(`/notes?id=${encodeURIComponent(id)}`), titleOf: () => null };

/** Note blocks, shown the way a page shows them, read only. */
function NoteBlocks({ body }: { body: string }) {
  const doc = useMemo<NoteDoc | null>(() => {
    try {
      const j = JSON.parse(body);
      const content = Array.isArray(j) ? j : j?.type === "doc" ? j.content : j?.type ? [j] : null;
      return Array.isArray(content) && content.length ? { type: "doc", content } : null;
    } catch {
      return null;
    }
  }, [body]);
  if (!doc) return <Markdown className="agent-prose">{body}</Markdown>;
  return (
    <div className="achat-note note-sheet" data-agent-note>
      <NoteEditor doc={doc} editable={false} links={NO_LINKS} onChange={() => {}} />
    </div>
  );
}

function Pending({ what }: { what: string }) {
  const { t } = useI18n();
  return (
    // No card: most of what it turns into sits on the chat itself.
    <div className="flex h-10 items-center gap-2 text-[13px] text-muted-foreground">
      <Loader2 className="size-3.5 animate-spin" />
      {what === "chart"
        ? t("agent.rich.pendingChart")
        : what === "note"
          ? t("agent.rich.pendingNote")
          : what === "answer"
            ? t("agent.rich.pendingAnswer")
            : what === "file"
              ? t("agent.rich.pendingFile")
              : t("agent.rich.pendingWidget")}
    </div>
  );
}

function hashStr(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

interface AnswerSaved {
  doc: NoteDoc;
  submitted: boolean;
}

function initialAnswerDoc(md: string): NoteDoc {
  const parsed = markdownToDoc(md) as NoteDoc;
  return Array.isArray(parsed.content) && parsed.content.length ? parsed : { type: "doc", content: [{ type: "paragraph" }] };
}

function readAnswerState(conv: string, message: number | undefined, hash: string): AnswerSaved | null {
  if (!conv) return null;
  try {
    const key = `etude.answer:${conv}:${message ?? "live"}:${hash}`;
    const raw = sessionStorage.getItem(key) ?? (message != null ? sessionStorage.getItem(`etude.answer:${conv}:live:${hash}`) : null);
    if (!raw) return null;
    const parsed = safeJsonParse<Partial<AnswerSaved> & { draft?: string }>(raw);
    if (!parsed) return null;
    if (parsed.doc && parsed.doc.type === "doc" && Array.isArray(parsed.doc.content)) {
      return { doc: parsed.doc, submitted: Boolean(parsed.submitted) };
    }
    if (typeof parsed.draft === "string") {
      return { doc: initialAnswerDoc(parsed.draft), submitted: Boolean(parsed.submitted) };
    }
    return null;
  } catch {
    return null;
  }
}

/** An inline answer card using the same rich TipTap Markdown/LaTeX editor as Etude notes, with a Submit button. */
function AnswerCard({ body }: { body: string }) {
  const { t } = useI18n();
  const host = useContext(RichContext);
  const send = useSend();
  const spec = useMemo(() => answerSpec(body), [body]);
  const hash = useMemo(() => hashStr(body), [body]);
  const initialSaved = useMemo(() => readAnswerState(host.conv, host.message, hash), [host.conv, host.message, hash]);
  const [doc, setDoc] = useState<NoteDoc>(() => initialSaved?.doc ?? initialAnswerDoc(spec.initial));
  const [sentDoc, setSentDoc] = useState(() => initialSaved?.submitted ? initialSaved.doc : null);
  const submitted = !!sentDoc;
  const [editing, setEditing] = useState(() => !(initialSaved?.submitted ?? false));
  const editorRef = useRef<NoteEditorHandle | null>(null);
  const bodyKeyRef = useRef(`${host.conv}|${host.message ?? "live"}|${hash}`);

  // If the card's message or spec changes (e.g. reused slot across chats), reload its saved doc.
  useEffect(() => {
    const nextKey = `${host.conv}|${host.message ?? "live"}|${hash}`;
    if (nextKey === bodyKeyRef.current) return;
    const prevParts = bodyKeyRef.current.split("|");
    bodyKeyRef.current = nextKey;
    if (prevParts[0] === host.conv && prevParts[1] === "live" && prevParts[2] === hash) return;
    const saved = readAnswerState(host.conv, host.message, hash);
    const nextDoc = saved?.doc ?? initialAnswerDoc(spec.initial);
    setDoc(nextDoc);
    editorRef.current?.replace(nextDoc);
    setSentDoc(saved?.submitted ? nextDoc : null);
    setEditing(!(saved?.submitted ?? false));
  }, [host.conv, host.message, hash, spec.initial]);

  useEffect(() => {
    if (!host.conv) return;
    try {
      const key = `etude.answer:${host.conv}:${host.message ?? "live"}:${hash}`;
      sessionStorage.setItem(key, JSON.stringify({ doc: sentDoc ?? doc, submitted }));
      if (host.message != null) sessionStorage.removeItem(`etude.answer:${host.conv}:live:${hash}`);
    } catch {}
  }, [host.conv, host.message, hash, doc, submitted, sentDoc]);

  const markdown = useMemo(() => docToMarkdown(doc as any).trim(), [doc]);
  const canSend = Boolean(host.send && markdown.length > 0);
  const submit = useCallback(() => {
    const latest = editorRef.current ? editorRef.current.json() : doc;
    const text = docToMarkdown(latest as any).trim();
    if (!text || !host.send) return;
    setDoc(latest);
    send(text);
    setSentDoc(latest);
    setEditing(false);
  }, [doc, host.send, send]);

  const title = spec.title || t("agent.rich.answerTitle");
  const placeholder = spec.placeholder || t("agent.rich.answerPlaceholder");
  const submitLabel = spec.submit || t("agent.rich.answerSubmit");
  const lockedView = submitted && !editing;

  return (
    <div className={cn("achat-card achat-answer", lockedView && "is-submitted")} data-agent-answer data-answer-state={lockedView ? "submitted" : "edit"}>
      <div className="achat-answer-head">
        <div className="flex min-w-0 items-center gap-1.5">
          {lockedView ? <Check className="size-3.5 shrink-0 text-primary" /> : <SquarePen className="size-3.5 shrink-0" />}
          <span className="truncate">{title}</span>
          {lockedView && <span className="achat-answer-sent">{t("agent.rich.answerSubmitted")}</span>}
        </div>
        {lockedView && (
          <button
            type="button"
            onClick={() => {
              setEditing(true);
              requestAnimationFrame(() => editorRef.current?.focusEnd());
            }}
            data-answer-edit
            className="achat-answer-ghost"
          >
            <Pencil className="size-3" />
            {t("agent.rich.answerEdit")}
          </button>
        )}
      </div>
      {spec.prompt && (
        <div className="achat-answer-prompt">
          <Markdown className="agent-prose text-[13.5px]">{spec.prompt}</Markdown>
        </div>
      )}
      <div className="achat-answer-note note-sheet" style={{ ["--answer-min-lines" as string]: String(spec.minLines) }}>
        <NoteEditor doc={doc} editable={editing} links={NO_LINKS} placeholder={placeholder} onChange={setDoc} onSubmit={submit} editorRef={editorRef} />
      </div>
      {!lockedView && (
        <div className="achat-answer-foot">
          {submitted && (
            <button type="button" onClick={() => {
              setDoc(sentDoc);
              editorRef.current?.replace(sentDoc);
              setEditing(false);
            }} className="achat-answer-ghost">
              {t("agent.rich.answerCancel")}
            </button>
          )}
          <button type="button" onClick={submit} disabled={!canSend} data-answer-submit className="achat-answer-submit">
            {submitLabel}
          </button>
        </div>
      )}
    </div>
  );
}

function Media({ src, alt }: { src: string; alt: string }) {
  const host = useContext(RichContext);
  const url = shownUrl(host, src);
  const name = alt || fileName(src);
  switch (mediaKind(src)) {
    case "image":
      return <Picture src={url} alt={alt} />;
    case "audio":
      return <VoicePlayer src={url} name={name} />;
    case "video":
      return <Video src={url} />;
    case "pdf":
      return <Pdf src={url} name={name} />;
    case "html":
      return isLocalPath(src) ? <FileWidget src={url} /> : <UrlWidget url={src} />;
    default:
      return isLocalPath(src) ? <Missing name={name} /> : <FileLink src={url} name={name} />;
  }
}

// ------------------------------------------------------------------ charts

const short = (v: number) => {
  const a = Math.abs(v);
  if (currentLocale() !== "en" && currentLocale() !== "en-XA") {
    return a >= 1e4
      ? formatNumber(v, { notation: "compact", maximumFractionDigits: 1 })
      : formatNumber(v, { useGrouping: false, maximumFractionDigits: a < 10 ? 2 : 1 });
  }
  if (a >= 1e9) return `${+(v / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${+(v / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${+(v / 1e3).toFixed(1)}k`;
  return String(+v.toFixed(a < 10 ? 2 : 1));
};

/** Monotone cubic spline (Fritsch-Carlson) so smooth curves never overshoot below zero. */
function monotonePath(pts: [number, number][]): string {
  const n = pts.length;
  if (n === 0) return "";
  if (n === 1) return `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  if (n === 2) return `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)} L${pts[1][0].toFixed(1)} ${pts[1][1].toFixed(1)}`;
  const dx: number[] = [];
  const dy: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1][0] - pts[i][0];
    dy[i] = pts[i + 1][1] - pts[i][1];
    m[i] = dy[i] / (dx[i] || 1);
  }
  const t = new Array<number>(n);
  t[0] = m[0];
  t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i] / m[i];
    const b = t[i + 1] / m[i];
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      t[i] = k * a * m[i];
      t[i + 1] = k * b * m[i];
    }
  }
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const c1x = pts[i][0] + dx[i] / 3;
    const c1y = pts[i][1] + (dx[i] * t[i]) / 3;
    const c2x = pts[i + 1][0] - dx[i] / 3;
    const c2y = pts[i + 1][1] - (dx[i] * t[i + 1]) / 3;
    d += ` C${c1x.toFixed(1)} ${c1y.toFixed(1)},${c2x.toFixed(1)} ${c2y.toFixed(1)},${pts[i + 1][0].toFixed(1)} ${pts[i + 1][1].toFixed(1)}`;
  }
  return d;
}

function Chart({ body }: { body: string }) {
  const { t, fmtNumber } = useI18n();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const spec = useMemo(() => chartSpec(body), [body]);
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const [hoverScatter, setHoverScatter] = useState<{ si: number; i: number } | null>(null);
  const [hidden, setHidden] = useState<Set<number>>(() => new Set());
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.floor(el.clientWidth)));
    ro.observe(el);
    setW(Math.floor(el.clientWidth));
    return () => ro.disconnect();
  }, []);
  useEffect(() => setHidden(new Set()), [body]);
  if (!spec) return <Markdown className="agent-prose">{"```json\n" + body + "\n```"}</Markdown>;
  const { type, x, series, unit } = spec;
  const round = type === "pie" || type === "donut";
  const hbar = type === "hbar";
  const scatter = type === "scatter";
  const seriesColor = (si: number, custom?: string) => custom ?? PALETTE[si % PALETTE.length];
  const names = scatter ? spec.points!.map((p) => p.name) : round ? x : series.map((s) => s.name);
  const colors = scatter ? spec.points!.map((p, i) => seriesColor(i, p.color)) : round ? x.map((_, i) => PALETTE[i % PALETTE.length]) : series.map((s, i) => seriesColor(i, s.color));
  const toggleSeries = (i: number) => {
    if (round || names.length <= 1) return;
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else if (next.size < names.length - 1) next.add(i);
      return next;
    });
  };
  const legend = round || names.filter(Boolean).length > 1;
  // "%" and "°" sit against the number; a word ("cards") takes a space.
  const word = /^\p{L}{2}/u.test(unit);
  const fmt = (v: number) => `${short(v)}${word ? " " : ""}${unit}`;
  // On the axis a word would repeat on every line; it stays in the readout.
  const tick = (v: number) => (word ? short(v) : fmt(v));

  let plot: React.ReactNode = null;
  let tooltip: React.ReactNode = null;
  const roundTotal = round ? series[0].data.reduce((a, b) => a + (b > 0 ? b : 0), 0) || 1 : 1;

  if (hbar) {
    const active = series.map((s, si) => ({ s, si })).filter(({ si }) => !hidden.has(si));
    const totals = x.map((_, i) => active.reduce((a, { s }) => a + Math.max(0, Number.isNaN(s.data[i] ?? NaN) ? 0 : s.data[i]), 0));
    const maxV = Math.max(...totals, 1);
    plot = (
      <div className="achat-hbar-list" onPointerLeave={() => setHover(null)}>
        {x.map((label, i) => {
          const tot = totals[i];
          const primaryColor = active.length === 1 ? colors[active[0].si] : colors[i % colors.length];
          return (
            <div key={i} className={cn("achat-hbar-item", hover != null && hover !== i && "is-dim")} onPointerEnter={() => setHover(i)}>
              <div className="achat-hbar-meta">
                <span className="truncate">{label}</span>
                <span style={{ color: active.length === 1 ? primaryColor : "var(--foreground)" }}>{fmt(tot)}</span>
              </div>
              <div className="achat-hbar-track">
                {active.map(({ s, si }) => {
                  const v = Math.max(0, Number.isNaN(s.data[i] ?? NaN) ? 0 : s.data[i]);
                  if (!v) return null;
                  const c = active.length === 1 ? colors[i % colors.length] : colors[si];
                  return <div key={si} className="achat-hbar-seg" style={{ width: `${(v / maxV) * 100}%`, background: c }} />;
                })}
              </div>
            </div>
          );
        })}
      </div>
    );
  } else if (w > 0 && round) {
    const data = series[0].data.map((v) => (v > 0 ? v : 0));
    const R = Math.min(84, Math.max(58, w * 0.24));
    const pad = 6;
    const size = (R + pad) * 2;
    const cx = R + pad;
    const cy = R + pad;
    const r = type === "donut" ? R * 0.62 : 0;
    const nonZero = data.filter((v) => v > 0).length;
    const gapRad = nonZero > 1 ? 0.025 : 0;
    let a0 = -Math.PI / 2;
    const arcs = data.map((v, i) => {
      const span = (v / roundTotal) * Math.PI * 2;
      const aStart = a0 + (span > gapRad * 2 ? gapRad / 2 : 0);
      const aEnd = a0 + span - (span > gapRad * 2 ? gapRad / 2 : 0);
      a0 += span;
      if (v <= 0) return null;
      const big = aEnd - aStart > Math.PI ? 1 : 0;
      const p = (a: number, rad: number) => `${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy + rad * Math.sin(a)).toFixed(2)}`;
      const full = v / roundTotal > 0.9999;
      const d = full
        ? `M ${cx} ${cy - R} A ${R} ${R} 0 1 1 ${cx - 0.01} ${cy - R} Z${r ? ` M ${cx} ${cy - r} A ${r} ${r} 0 1 0 ${cx + 0.01} ${cy - r} Z` : ""}`
        : r
          ? `M ${p(aStart, R)} A ${R} ${R} 0 ${big} 1 ${p(aEnd, R)} L ${p(aEnd, r)} A ${r} ${r} 0 ${big} 0 ${p(aStart, r)} Z`
          : `M ${cx} ${cy} L ${p(aStart, R)} A ${R} ${R} 0 ${big} 1 ${p(aEnd, R)} Z`;
      return (
        <path
          key={i}
          d={d}
          fillRule="evenodd"
          fill={colors[i]}
          className={cn("achat-chart-slice", hover === i && "is-on")}
          opacity={hover == null || hover === i ? 1 : 0.3}
          onPointerEnter={() => setHover(i)}
          onPointerLeave={() => setHover(null)}
        />
      );
    });
    const centerSub = hover != null ? (x[hover] ?? "").slice(0, 14) : word ? unit : t("agent.rich.chartTotal");
    plot = (
      <svg width={size} height={size} className="shrink-0" role="img" aria-label={spec.title ?? t("agent.rich.chartAria")}>
        {type === "donut" && <circle cx={cx} cy={cy} r={(R + r) / 2} fill="none" stroke="color-mix(in oklab, var(--foreground) 7%, transparent)" strokeWidth={R - r} />}
        {arcs}
        {type === "donut" && (
          <>
            <text x={cx} y={cy - 5} textAnchor="middle" dominantBaseline="central" className="achat-chart-big">
              {hover != null ? fmtFixedPercent(data[hover] / roundTotal, 0) : short(roundTotal)}
            </text>
            <text x={cx} y={cy + 14} textAnchor="middle" dominantBaseline="central" className="achat-chart-big-sub">
              {centerSub}
            </text>
          </>
        )}
      </svg>
    );
  } else if (w > 0) {
    const H = Math.round(Math.min(250, Math.max(178, w * 0.46)));
    const pts = (spec.points ?? []).map((p, si) => ({ p, si })).filter(({ si }) => !hidden.has(si));
    const activeSeries = series.map((s, si) => ({ s, si, kind: s.type ?? (type === "bar" ? "bar" : type === "area" ? "area" : "line") })).filter(({ si }) => !hidden.has(si));
    const barSeries = activeSeries.filter((a) => a.kind === "bar");
    const lineSeries = activeSeries.filter((a) => a.kind !== "bar");
    const hasBars = barSeries.length > 0;
    const n = x.length;
    const stackedBars = spec.stacked && barSeries.length > 1;
    const stackedArea = spec.stacked && type === "area" && !hasBars && lineSeries.length > 1;
    const vals: number[] = [];
    if (scatter) {
      pts.forEach(({ p }) => p.data.forEach((d) => vals.push(d[1])));
    } else {
      if (stackedBars) {
        x.forEach((_, i) => vals.push(barSeries.reduce((a, { s }) => a + (Number.isNaN(s.data[i] ?? NaN) ? 0 : Math.max(0, s.data[i])), 0)));
      } else {
        barSeries.forEach(({ s }) => s.data.forEach((v) => !Number.isNaN(v) && vals.push(v)));
      }
      if (stackedArea) {
        x.forEach((_, i) => vals.push(lineSeries.reduce((a, { s }) => a + (Number.isNaN(s.data[i] ?? NaN) ? 0 : Math.max(0, s.data[i])), 0)));
      } else {
        lineSeries.forEach(({ s }) => s.data.forEach((v) => !Number.isNaN(v) && vals.push(v)));
      }
    }
    if (spec.target) vals.push(spec.target.value);
    const lo0 = vals.length ? Math.min(...vals) : 0;
    const hi0 = vals.length ? Math.max(...vals) : 1;
    const baseline = hasBars || type === "area";
    const yt = chartTicks(Math.min(0, lo0), baseline ? Math.max(0, hi0) : hi0);
    const lo = yt[0];
    const hi = yt[yt.length - 1];
    const left = 10 + Math.max(...yt.map((t) => tick(t).length)) * 6.5;
    const top = spec.annotations?.length || spec.values ? 22 : 12;
    const bottom = 24;
    const right = 16;
    const pw = Math.max(40, w - left - right);
    const ph = H - top - bottom;
    const Y = (v: number) => top + ph - ((v - lo) / (hi - lo || 1)) * ph;
    const xs = scatter ? pts.flatMap(({ p }) => p.data.map((d) => d[0])) : [];
    const xt = scatter ? chartTicks(Math.min(...xs), Math.max(...xs), Math.max(2, Math.floor(pw / 72))) : [];
    const band = pw / Math.max(1, n);
    const X = scatter
      ? (v: number) => left + ((v - xt[0]) / (xt[xt.length - 1] - xt[0] || 1)) * pw
      : hasBars
        ? (i: number) => left + band * (i + 0.5)
        : (i: number) => left + (n > 1 ? (pw * i) / (n - 1) : pw / 2);

    // Non-overlapping X labels: pick evenly spaced indices, always showing first & last cleanly.
    const maxLabelPx = Math.max(...x.map((l) => l.length), 1) * 6.4 + 14;
    const stepPx = hasBars ? band : pw / Math.max(1, n - 1);
    const every = Math.max(1, Math.ceil(maxLabelPx / Math.max(1, stepPx)));
    const xIndices = new Set<number>();
    if (!scatter && n > 0) {
      xIndices.add(0);
      for (let i = every; i < n; i += every) {
        if (i === n - 1 || (n - 1 - i) * stepPx >= maxLabelPx * 0.85) xIndices.add(i);
      }
      if (n > 1) xIndices.add(n - 1);
    }

    const defs: React.ReactNode[] = [
      <filter key="glow" id={`${uid}-glow`} x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur stdDeviation="2.2" result="b" />
        <feMerge>
          <feMergeNode in="b" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>,
    ];
    colors.forEach((c, si) => {
      defs.push(
        <linearGradient key={`a${si}`} id={`${uid}-a-${si}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={c} stopOpacity={0.36} />
          <stop offset="82%" stopColor={c} stopOpacity={0.04} />
          <stop offset="100%" stopColor={c} stopOpacity={0} />
        </linearGradient>,
      );
    });

    const marks: React.ReactNode[] = [];
    if (scatter) {
      pts.forEach(({ p, si }) => {
        const c = colors[si];
        p.data.forEach((d, i) => {
          const on = hoverScatter?.si === si && hoverScatter?.i === i;
          marks.push(
            <g key={`${si}-${i}`}>
              <circle cx={X(d[0])} cy={Y(d[1])} r={on ? 10 : 6} fill={c} opacity={on ? 0.28 : 0.14} />
              <circle cx={X(d[0])} cy={Y(d[1])} r={on ? 4.8 : 3.4} fill={c} stroke="var(--background)" strokeWidth={1.3} opacity={hoverScatter == null || on ? 1 : 0.45} />
            </g>,
          );
        });
      });
    } else {
      // Bars first so combo lines sit cleanly on top
      if (hasBars) {
        const k = stackedBars ? 1 : barSeries.length;
        const bw = Math.min(44, (band * 0.72) / k);
        x.forEach((_, i) => {
          let base = 0;
          barSeries.forEach(({ s, si }, bi) => {
            const v = s.data[i];
            if (v === undefined || Number.isNaN(v)) return;
            const y0 = stackedBars ? Y(base) : Y(Math.max(lo, Math.min(0, hi)));
            const y1 = stackedBars ? Y(base + Math.max(0, v)) : Y(v);
            if (stackedBars) base += Math.max(0, v);
            const isTop = !stackedBars || bi === barSeries.length - 1 || barSeries.slice(bi + 1).every(({ s: ns }) => !(ns.data[i] > 0));
            const cx = (X as (i: number) => number)(i) + (stackedBars ? 0 : (bi - (k - 1) / 2) * bw);
            const rawH = Math.abs(y1 - y0);
            const segH = Math.max(1.5, stackedBars && rawH > 2 ? rawH - 1 : rawH);
            const topY = Math.min(y0, y1);
            marks.push(
              <rect
                key={`bar-${si}-${i}`}
                x={cx - bw / 2 + 0.75}
                y={topY}
                width={Math.max(2, bw - 1.5)}
                height={segH}
                rx={isTop ? Math.min(4, bw / 3) : 1.2}
                fill={colors[si]}
                className="achat-chart-bar"
                opacity={hover == null || hover === i ? 1 : 0.34}
              />,
            );
            if (spec.values && !stackedBars && rawH > 0) {
              marks.push(<text key={`bv-${si}-${i}`} x={cx} y={topY - 5} textAnchor="middle" className="achat-chart-val">{short(v)}</text>);
            }
          });
          if (spec.values && stackedBars && base > 0) {
            marks.push(<text key={`bsv-${i}`} x={(X as (i: number) => number)(i)} y={Y(base) - 5} textAnchor="middle" className="achat-chart-val">{short(base)}</text>);
          }
        });
      }

      // Line & Area series
      const base = x.map(() => 0);
      lineSeries.forEach(({ s, si, kind }) => {
        const c = colors[si];
        const run: [number, number, number, number][] = [];
        s.data.forEach((v, i) => {
          if (Number.isNaN(v)) return;
          const b = stackedArea ? base[i] : 0;
          run.push([(X as (i: number) => number)(i), Y(b + v), Y(stackedArea ? b : Math.max(lo, 0)), i]);
          if (stackedArea) base[i] += v;
        });
        if (!run.length) return;
        const xy = run.map((p): [number, number] => [p[0], p[1]]);
        const lineD = spec.smooth ? monotonePath(xy) : xy.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
        if (kind === "area") {
          const floorPts = [...run].reverse().map((p): [number, number] => [p[0], p[2]]);
          const floorD = stackedArea && spec.smooth ? monotonePath(floorPts).replace(/^M/, "L") : floorPts.map((p) => `L${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
          marks.push(<path key={`a${si}`} d={`${lineD} ${floorD} Z`} fill={`url(#${uid}-a-${si})`} />);
        }
        marks.push(<path key={`l${si}`} d={lineD} fill="none" stroke={c} strokeWidth={2.3} strokeLinejoin="round" strokeLinecap="round" filter={`url(#${uid}-glow)`} />);
        run.forEach((p) => {
          const idx = p[3];
          const isH = hover === idx;
          if (isH) marks.push(<circle key={`halo-${si}-${idx}`} cx={p[0]} cy={p[1]} r={8} fill={c} opacity={0.25} />);
          if (run.length <= 40 || isH) {
            marks.push(<circle key={`p${si}-${idx}`} cx={p[0]} cy={p[1]} r={isH ? 4.4 : 2.9} fill={c} stroke="var(--background)" strokeWidth={isH ? 1.6 : 1.1} />);
          }
          if (spec.values && !isH) {
            marks.push(<text key={`lv-${si}-${idx}`} x={p[0]} y={p[1] - 8} textAnchor="middle" className="achat-chart-val">{short(s.data[idx])}</text>);
          }
        });
      });

      // Annotations
      spec.annotations?.forEach((ann, ai) => {
        const idx = typeof ann.x === "number" ? ann.x : x.indexOf(ann.x);
        if (idx < 0 || idx >= n) return;
        const targetS = activeSeries[ann.series ?? 0] ?? activeSeries[0];
        if (!targetS) return;
        const v = stackedBars ? barSeries.reduce((a, { s }) => a + Math.max(0, s.data[idx] || 0), 0) : targetS.s.data[idx];
        if (Number.isNaN(v)) return;
        const px = (X as (i: number) => number)(idx);
        const py = Math.max(11, Y(v) - 10);
        const anchor = idx === 0 ? "start" : idx === n - 1 ? "end" : "middle";
        marks.push(
          <text key={`ann-${ai}`} x={px} y={py} textAnchor={anchor} fill={colors[targetS.si]} className="achat-chart-ann">
            {ann.label}
          </text>,
        );
      });
    }

    const pick = (e: React.PointerEvent<SVGSVGElement>) => {
      const z = cssZoom(e.currentTarget) || 1;
      const rect = e.currentTarget.getBoundingClientRect();
      const px = (e.clientX - rect.left) / z;
      const py = (e.clientY - rect.top) / z;
      if (scatter) {
        let best: { si: number; i: number; d: number } | null = null;
        pts.forEach(({ p, si }) =>
          p.data.forEach((pt, i) => {
            const dist = Math.hypot(X(pt[0]) - px, Y(pt[1]) - py);
            if (dist < 28 && (!best || dist < best.d)) best = { si, i, d: dist };
          }),
        );
        setHoverScatter(best ? { si: (best as { si: number; i: number }).si, i: (best as { si: number; i: number }).i } : null);
        return;
      }
      if (!n) return;
      const i = hasBars ? Math.floor((px - left) / band) : Math.round(((px - left) / pw) * (n - 1));
      setHover(i >= 0 && i < n ? i : null);
    };

    const hoverX = hover != null && !scatter ? (X as (i: number) => number)(hover) : hoverScatter ? X(spec.points![hoverScatter.si].data[hoverScatter.i][0]) : null;
    plot = (
      <svg width={w} height={H} role="img" aria-label={spec.title ?? t("agent.rich.chartAria")} onPointerMove={pick} onPointerLeave={() => { setHover(null); setHoverScatter(null); }} className="block touch-pan-y cursor-crosshair">
        <defs>{defs}</defs>
        {yt.map((t, idx) => (
          <g key={t}>
            <line x1={left} x2={left + pw} y1={Y(t)} y2={Y(t)} className={idx === 0 || t === 0 ? "achat-chart-zero" : "achat-chart-grid"} />
            <text x={left - 7} y={Y(t)} textAnchor="end" dominantBaseline="central" className="achat-chart-tick">{tick(t)}</text>
          </g>
        ))}
        {spec.target && (
          <g>
            <line x1={left} x2={left + pw} y1={Y(spec.target.value)} y2={Y(spec.target.value)} className="achat-chart-target" />
            {spec.target.label && <text x={left + pw} y={Y(spec.target.value) - 5} textAnchor="end" fill="var(--highlight)" className="achat-chart-ann">{spec.target.label}</text>}
          </g>
        )}
        {scatter
          ? xt.map((t) => <text key={t} x={X(t)} y={H - 6} textAnchor="middle" className="achat-chart-tick">{short(t)}</text>)
          : x.map((l, i) => (xIndices.has(i) ? <text key={i} x={(X as (i: number) => number)(i)} y={H - 6} textAnchor={!hasBars && i === 0 && n > 1 ? "start" : !hasBars && i === n - 1 && n > 1 ? "end" : "middle"} className={cn("achat-chart-tick", hover === i && "is-on")}>{l}</text> : null))}
        {hoverX != null && <line x1={hoverX} x2={hoverX} y1={top} y2={top + ph} className="achat-chart-cross" />}
        {marks}
      </svg>
    );

    if (hoverX != null) {
      const flip = hoverX > w * 0.56;
      const tipStyle = flip ? { right: Math.max(4, w - hoverX + 12), top: 8 } : { left: Math.max(4, hoverX + 12), top: 8 };
      if (scatter && hoverScatter) {
        const p = spec.points![hoverScatter.si];
        const pt = p.data[hoverScatter.i];
        tooltip = (
          <div className="achat-chart-tip" style={tipStyle}>
            {p.name && <div className="achat-chart-tip-head"><span>{p.name}</span></div>}
            <div className="achat-chart-tip-row">
              <span className="achat-chart-tip-k"><i style={{ background: colors[hoverScatter.si] }} />({short(pt[0])}, {fmt(pt[1])})</span>
            </div>
          </div>
        );
      } else if (hover != null) {
        const rows = activeSeries
          .map(({ s, si }) => ({ name: s.name || spec.title || t("agent.rich.chartValue"), v: s.data[hover], color: colors[si] }))
          .filter((r) => r.v !== undefined && !Number.isNaN(r.v));
        const stackSum = stackedBars || stackedArea ? rows.reduce((a, r) => a + Math.max(0, r.v), 0) : null;
        tooltip = (
          <div className="achat-chart-tip" style={tipStyle}>
            <div className="achat-chart-tip-head">
              <span>{x[hover]}</span>
              {stackSum != null && <span>{fmt(stackSum)}</span>}
            </div>
            {rows.map((r, ri) => (
              <div key={ri} className="achat-chart-tip-row">
                <span className="achat-chart-tip-k"><i style={{ background: r.color }} />{r.name}</span>
                <b>{fmt(r.v)}</b>
              </div>
            ))}
          </div>
        );
      }
    }
  }

  return (
    <div className={cn("achat-chart", spec.frame === "card" ? "achat-card" : "is-bare")} data-agent-chart>
      {(spec.title || spec.subtitle) && (
        <div className="achat-chart-head">
          <div className="achat-chart-titles">
            {spec.title && <span className="achat-chart-title">{spec.title}</span>}
            {spec.subtitle && <span className="achat-chart-sub">{spec.subtitle}</span>}
          </div>
        </div>
      )}
      {legend && !round && (
        <ul className="achat-chart-legend">
          {names.map((name, i) => (
            <li key={i} className={cn(hidden.has(i) && "is-off")} onClick={() => toggleSeries(i)} title={t("agent.rich.chartToggleSeriesTitle")}>
              <i style={{ background: colors[i] }} />
              <span className="truncate">{name || t("agent.rich.chartSeriesFallback", { n: fmtNumber(i + 1) })}</span>
            </li>
          ))}
        </ul>
      )}
      <div ref={box} className={cn("achat-chart-stage", round && "flex flex-wrap items-center gap-x-5 gap-y-3")}>
        {plot}
        {tooltip}
        {legend && round && (
          <ul className="achat-chart-legend is-list">
            {names.map((name, i) => {
              const val = Math.max(0, series[0].data[i] ?? 0);
              const pct = Math.round((val / roundTotal) * 100);
              return (
                <li key={i} className={cn(hover != null && hover !== i && "is-off")} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
                  <i style={{ background: colors[i] }} />
                  <span className="truncate">{name || t("agent.rich.chartSeriesFallback", { n: fmtNumber(i + 1) })}</span>
                  <b>{fmt(val)} · {fmtFixedPercent(pct / 100, 0)}</b>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the reply

function segEqual(a: Seg, b: Seg): boolean {
  if (a === b) return true;
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "md":
      return a.text === (b as typeof a).text;
    case "widget":
      return a.body === (b as typeof a).body && a.bare === (b as typeof a).bare;
    case "chart":
    case "note":
    case "answer":
      return a.body === (b as typeof a).body;
    case "media":
      return a.src === (b as typeof a).src && a.alt === (b as typeof a).alt;
    case "sticker":
      return a.src === (b as typeof a).src;
    case "pending":
      return a.what === (b as typeof a).what;
    case "open":
      return a.note === (b as typeof a).note && a.side === (b as typeof a).side;
    case "cards": {
      const ba = (b as typeof a).attrs;
      const ak = Object.keys(a.attrs);
      const bk = Object.keys(ba);
      return ak.length === bk.length && ak.every((k) => a.attrs[k] === ba[k]);
    }
    case "row": {
      const br = b as typeof a;
      return (
        a.widths.length === br.widths.length &&
        a.widths.every((w, i) => w === br.widths[i]) &&
        a.cols.length === br.cols.length &&
        a.cols.every((col, i) => col.length === br.cols[i].length && col.every((s, j) => segEqual(s, br.cols[i][j])))
      );
    }
    case "aside": {
      const bs = b as typeof a;
      return (
        a.side === bs.side &&
        a.width === bs.width &&
        a.aside.length === bs.aside.length &&
        a.body.length === bs.body.length &&
        a.aside.every((s, i) => segEqual(s, bs.aside[i])) &&
        a.body.every((s, i) => segEqual(s, bs.body[i]))
      );
    }
  }
}

/** One thing a reply shows that isn't text. */
export const RichBlock = memo(
  function RichBlock({ seg }: { seg: Exclude<Seg, { kind: "md" }> }) {
    const host = useContext(RichContext);
    switch (seg.kind) {
      case "widget":
        return <Widget body={seg.body} bare={seg.bare ?? true} />;
      case "chart":
        return <Chart body={seg.body} />;
      case "note":
        return <NoteBlocks body={seg.body} />;
      case "answer":
        return <AnswerCard body={seg.body} />;
      case "media":
        return <Media key={seg.src} src={seg.src} alt={seg.alt} />;
      case "sticker":
        return <Picture src={shownUrl(host, seg.src)} alt="" sticker />;
      case "cards":
        return <Cards attrs={seg.attrs} />;
      case "pending":
        return <Pending what={seg.what} />;
      case "open":
        return <OpenNote seg={seg} />;
      case "row":
        return <Row seg={seg} />;
      case "aside":
        return <Aside seg={seg} />;
    }
  },
  (prev, next) => segEqual(prev.seg, next.seg),
);

export const OPEN_NOTE_EVENT = "etude:open-note";
export type OpenNoteDetail = {
  note: string;
  side: "left" | "right" | "top" | "bottom";
  conv: string;
  mode?: "split" | "tab";
  /** True when auto-opening from full-screen Etudex: prepares the tab silently in Notebook without navigating away. */
  background?: boolean;
  handled?: boolean;
};
const OPENED_KEY = "etude.agent.opened";

/** A note the reply opens (`::open{note side}`):
 *  - From the right-side Etudex sidebar, opens the note immediately in Notebook beside the sidebar.
 *  - From full-screen Etudex (/agents), auto-opens silently in Notebook (`background: true`) without leaving Etudex;
 *    explicitly clicking the rendered button always redirects straight to that tab in Notebook (`background: false`). */
function OpenNote({ seg }: { seg: Extract<Seg, { kind: "open" }> }) {
  const { t, locale } = useI18n();
  const host = useContext(RichContext);
  const inEtudex = !!host.docked;
  const dispatchOpen = useCallback(
    (background: boolean) => {
      const detail: OpenNoteDetail = { note: seg.note, side: seg.side, conv: host.conv, background };
      window.dispatchEvent(new CustomEvent(OPEN_NOTE_EVENT, { detail }));
      if (!detail.handled && !background) navigate(`/notes?id=${encodeURIComponent(seg.note)}`);
    },
    [seg.note, seg.side, host.conv],
  );
  useEffect(() => {
    const key = `${host.conv}|${seg.note}|${seg.side}`;
    const parsed = safeJsonParse<unknown>(localStorage.getItem(OPENED_KEY));
    const done = Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
    if (done.includes(key)) return;
    try {
      localStorage.setItem(OPENED_KEY, JSON.stringify([...done, key].slice(-200)));
    } catch {}
    dispatchOpen(!!host.docked);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const openLabel = inEtudex
    ? locale.startsWith("pt")
      ? "Abrir no Caderno"
      : "Open in Notebook"
    : seg.side === "left"
      ? t("agent.rich.openedLeft")
      : seg.side === "top"
        ? t("agent.rich.openedTop")
        : seg.side === "bottom"
          ? t("agent.rich.openedBottom")
          : t("agent.rich.openedRight");
  return (
    <button
      type="button"
      onClick={() => dispatchOpen(false)}
      data-agent-open={seg.note}
      className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground outline-ring hover:text-foreground focus-visible:outline-2"
    >
      {inEtudex ? <BookOpen className="size-3.5" /> : <PanelRight className="size-3.5" />}
      {openLabel}
    </button>
  );
}

/** The things of a reply, in order: text runs as prose, the rest as their own blocks. */
function Segs({ segs }: { segs: Seg[] }) {
  return <>{segs.map((s, k) => (s.kind === "md" ? <RichMarkdown key={k} className="agent-prose" text={s.text} /> : <div key={k} className="achat-rich" data-agent-rich={s.kind}><RichBlock seg={s} /></div>))}</>;
}

/** A floated box (`:::aside … :::`) with the rest of the reply wrapping around it, like an encyclopedia's infobox. */
function Aside({ seg }: { seg: Extract<Seg, { kind: "aside" }> }) {
  return (
    <div className="achat-wrap">
      <div className="achat-flow">
        <aside className={cn("achat-aside", seg.side === "left" && "achat-aside-left")} style={{ width: seg.width }}>
          <Segs segs={seg.aside} />
        </aside>
        <Segs segs={seg.body} />
      </div>
    </div>
  );
}

/** Columns side by side (`:::row … :::col … :::`); they stack when the chat is too narrow for them. */
function Row({ seg }: { seg: Extract<Seg, { kind: "row" }> }) {
  return (
    <div className="achat-row-wrap">
      <div className="achat-row" data-cols={seg.cols.length} style={{ gridTemplateColumns: seg.widths.map((w) => `minmax(0, ${w}fr)`).join(" ") }}>
        {seg.cols.map((col, c) => (
          <div key={c} className="achat-col">
            <Segs segs={col} />
          </div>
        ))}
      </div>
    </div>
  );
}

let folderCache: { folders: LocalFolder[]; at: number } | null = null;
let folderFlight: Promise<LocalFolder[]> | null = null;

function loadLocalFolders(): Promise<LocalFolder[]> {
  if (folderCache && Date.now() - folderCache.at < 10_000) return Promise.resolve(folderCache.folders);
  if (folderFlight) return folderFlight;
  folderFlight = api
    .folders()
    .then((r) => {
      const folders = r.available && Array.isArray(r.folders) ? r.folders.filter((f) => !f.missing && !f.elsewhere) : [];
      folderCache = { folders, at: Date.now() };
      return folders;
    })
    .catch(() => folderCache?.folders ?? [])
    .finally(() => {
      folderFlight = null;
    });
  return folderFlight;
}

/**
 * Splits a growing streaming Markdown string at safe completed top-level block boundaries (`\n\n` outside
 * open code fences and display math blocks) so completed blocks freeze inside memoized `RichMarkdown`
 * instances and only the active tail block re-parses on each streamed delta.
 */
function splitStreamingBlocks(text: string): string[] | null {
  if (text.length < 320) return null;
  // Reference-style link definitions require whole-document parsing to resolve cleanly.
  if (/^\s*\[[^\]]+\]:\s/m.test(text)) return null;
  const lines = text.split("\n");
  const blocks: string[] = [];
  let buf: string[] = [];
  let fence: string | null = null;
  let inMath = false;

  const flush = () => {
    if (!buf.length) return;
    const chunk = buf.join("\n").trim();
    if (chunk) blocks.push(chunk);
    buf = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const fm = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fm) {
      if (!fence) fence = fm[1][0].repeat(fm[1].length);
      else if (trimmed.startsWith(fence) && /^\s*(`{3,}|~{3,})\s*$/.test(line)) fence = null;
      buf.push(line);
      continue;
    }
    if (!fence) {
      if (trimmed === "$$" || trimmed === "\\[" || trimmed === "\\]") {
        inMath = !inMath;
      }
      if (!inMath && trimmed === "" && buf.length > 0) {
        const nextLine = lines[i + 1];
        // Avoid splitting indented list continuations or mid-block blank lines before indented code.
        if (nextLine !== undefined && !/^[ \t]/.test(nextLine)) {
          flush();
          continue;
        }
      }
    }
    buf.push(line);
  }
  flush();
  return blocks.length > 1 ? blocks : null;
}

/** A run of the reply's Markdown; when `live` is true, completed blocks are memoized independently of the streaming tail. */
export const RichMarkdown = memo(function RichMarkdown({ text, className, live = false }: { text: string; className?: string; live?: boolean }) {
  const streamedBlocks = useMemo(() => (live ? splitStreamingBlocks(text) : null), [text, live]);
  const host = useContext(RichContext);
  const hasFileLink = !streamedBlocks && /file:\/\//i.test(text);
  const [folders, setFolders] = useState<LocalFolder[]>(() => (hasFileLink && folderCache ? folderCache.folders : []));
  useEffect(() => {
    if (!hasFileLink) return;
    let alive = true;
    void loadLocalFolders().then((f) => {
      if (alive) setFolders(f);
    });
    return () => {
      alive = false;
    };
  }, [hasFileLink]);
  const body = useMemo(() => (streamedBlocks ? "" : localFileLinks(localImages(text, host), folders)), [streamedBlocks, text, host, folders]);
  const onClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
      if (!a) return;
      const raw = a.getAttribute("href") ?? "";
      if (!raw.startsWith("/notes?")) return;
      let id: string | null = null;
      try {
        id = new URL(a.href, window.location.href).searchParams.get("id");
      } catch {
        return;
      }
      if (!id) return;
      e.preventDefault();
      const detail: OpenNoteDetail = { note: id, side: "right", conv: host.conv, mode: "tab", background: false };
      window.dispatchEvent(new CustomEvent(OPEN_NOTE_EVENT, { detail }));
      if (!detail.handled) navigate(`/notes?id=${encodeURIComponent(id)}`);
    },
    [host.conv],
  );
  if (streamedBlocks) {
    return (
      <>
        {streamedBlocks.map((chunk, i) => (
          <RichMarkdown key={i} className={className} text={chunk} />
        ))}
      </>
    );
  }
  return <Markdown className={className} decorate={decorateReply} onClick={onClick}>{body}</Markdown>;
});

function decorateReply(el: HTMLElement) {
  markCitations(el);
  if (isPhone()) addCodeCopy(el);
}

/** A phone can't select across a code block well: each one gets a head with its language and a copy button. */
function addCodeCopy(root: HTMLElement) {
  for (const code of root.querySelectorAll<HTMLElement>("pre > code")) {
    const pre = code.parentElement!;
    if (pre.parentElement?.classList.contains("m-code")) continue;
    // Highlighting rewrites the block afterwards; copy what the reply said.
    const text = (code.textContent ?? "").replace(/\n$/, "");
    if (!text) continue;
    const box = document.createElement("div");
    box.className = "m-code";
    const head = document.createElement("div");
    head.className = "m-code-head";
    const lang = document.createElement("span");
    lang.textContent = /language-([\w#+.-]+)/.exec(code.className)?.[1] ?? "";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = translate("agent.phone.code.copy");
    let timer = 0;
    button.addEventListener("click", () => {
      void navigator.clipboard.writeText(text).then(
        () => {
          haptic("success");
          button.textContent = translate("agent.message.copied");
          window.clearTimeout(timer);
          timer = window.setTimeout(() => {
            button.textContent = translate("agent.phone.code.copy");
          }, 1600);
        },
        () => toast.error(translate("agent.phone.code.copyFailed")),
      );
    });
    head.append(lang, button);
    pre.replaceWith(box);
    box.append(head, pre);
  }
}

/** A link whose text is just a number, [1](url "title"), is a citation: a small numbered chip. */
function markCitations(el: HTMLElement) {
  for (const a of el.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    if (!/^\d{1,3}$/.test(a.textContent?.trim() ?? "") || !/^https?:/i.test(a.getAttribute("href") ?? "")) continue;
    a.classList.add("achat-cite");
    if (!a.title) a.title = hostOf(a.href);
  }
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

export type Citation = { n: number; url: string; title: string; host: string };

const CITE = /\[(\d{1,3})\]\((https?:\/\/[^\s)]+)(?:\s+"([^"]*)")?\)/g;

/** The numbered citations a reply's text makes, once each, in number order. */
export function citations(texts: string[]): Citation[] {
  const seen = new Map<number, Citation>();
  for (const t of texts)
    for (const m of t.replace(/```[\s\S]*?```/g, "").matchAll(CITE)) {
      const n = Number(m[1]);
      const prev = seen.get(n);
      if (!prev || (!prev.title && m[3])) seen.set(n, { n, url: m[2], title: m[3]?.trim() || "", host: hostOf(m[2]) });
    }
  return [...seen.values()].sort((a, b) => a.n - b.n);
}

/** The Sources list under a reply that cited pages. */
export const SourceList = memo(function SourceList({ items }: { items: Citation[] }) {
  const { t } = useI18n();
  if (!items.length) return null;
  return (
    <div className="achat-sources" data-agent-sources>
      <div className="achat-sources-h">{t("agent.rich.sourcesHeading")}</div>
      <ol>
        {items.map((c) => (
          <li key={c.n}>
            <a href={c.url} target="_blank" rel="noopener noreferrer" title={c.url}>
              <span className="achat-sources-n">{c.n}</span>
              <span className="achat-sources-t">{c.title || c.host}</span>
              {c.title && <span className="achat-sources-d">{c.host}</span>}
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
});
