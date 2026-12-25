import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { HtmlFrame } from "@/editor/note-embed";
import { etudeFetch } from "@/lib/transport";
import { withBase } from "@/lib/router";
import { isLocalPath } from "@/lib/agent-rich";
import { IN_CARD_FLATTEN_CSS, widgetLookCss } from "../widget-ui-kit";
import { useI18n } from "@/lib/i18n";
import { RichContext, shownUrl, useSend } from "./host.ts";
import { Missing, fileName } from "./media.tsx";
import { Pending } from "./pending.tsx";

// The frame a widget runs in speaks to the chat through etude.send (and hermes.send, so a widget written for
// Lotus works as it is), and automatically loads Etude's native Widget UI Kit (.ew-* classes, Computer Modern
// math fonts, and flat zero-specificity base controls).
const BRIDGE_SCRIPT = `<script>(()=>{const send=t=>{if(navigator.userActivation&&!navigator.userActivation.isActive)return;parent.postMessage({etudeEmbed:1,send:String(t)},"*")};window.etude=Object.assign(window.etude||{},{send});window.hermes=Object.assign(window.hermes||{},{send});addEventListener("click",e=>{const el=e.target&&e.target.closest&&e.target.closest("[data-etude-send],[data-hermes-send]");if(el)send(el.getAttribute("data-etude-send")||el.getAttribute("data-hermes-send"))})})()</script>`;

/** Without a card (`bare`): no box, no padding of its own, the chat's background showing through.
 *  Inside a card (`!bare`): flatten inner `.ew-surface` cards so nested card-in-a-card borders never appear. */
const BARE = `<style>body{padding:0}</style>`;

function widgetBridge(bare: boolean, allowSend = true, inCard = false): string {
  const surfaceCss = bare ? (inCard ? BARE + IN_CARD_FLATTEN_CSS : BARE) : IN_CARD_FLATTEN_CSS;
  return widgetLookCss() + (allowSend ? BRIDGE_SCRIPT : "") + surfaceCss;
}

export const DECLARATIVE_SPEC_KINDS: ReadonlySet<string> = new Set([
  "tree",
  "graph",
  "plane",
  "trace",
  "plot",
  "surface3d",
  "equation",
  "manim",
]);

export function isDeclarativeSpecKind(kind: string): boolean {
  return DECLARATIVE_SPEC_KINDS.has(kind);
}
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
    runtimeModulePromise = import("../../lib/etude-widgets-runtime")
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

export interface SpecWidgetProps {
  spec: Record<string, unknown>;
  height?: number;
  bare?: boolean;
  allowSend?: boolean;
  inCard?: boolean;
  fallback?: ReactNode;
}

/** Lazy-loaded renderer for model-agnostic declarative JSON widget specs (`kind: tree | graph | plane | trace | plot | surface3d | equation | manim`). */
export function SpecWidget({ spec, height, bare = true, allowSend = true, inCard = false, fallback }: SpecWidgetProps) {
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

  if (!html) return <>{fallback ?? <Pending what="widget" />}</>;
  return <HtmlWidget html={html} height={height} bare={bare} allowSend={allowSend} inCard={inCard} fallback={fallback} />;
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

function HtmlWidget({
  html,
  height,
  bare = false,
  allowSend = true,
  inCard = false,
  fallback,
}: {
  html: string;
  height?: number;
  bare?: boolean;
  allowSend?: boolean;
  inCard?: boolean;
  fallback?: ReactNode;
}) {
  const { t } = useI18n();
  const send = useSend();
  const head = useMemo(() => widgetBridge(bare, allowSend, inCard), [bare, allowSend, inCard]);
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
      {!ready && (fallback ?? <Pending what="widget" />)}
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

export function FileWidget({ src, height, bare = false, allowSend = false }: { src: string; height?: number; bare?: boolean; allowSend?: boolean }) {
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
export function UrlWidget({ url, height, bare = false }: { url: string; height?: number; bare?: boolean }) {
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
export function Widget({ body, bare = true }: { body: string; bare?: boolean }) {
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

export function Cards({ attrs }: { attrs: Record<string, string> }) {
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
