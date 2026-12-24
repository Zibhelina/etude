// Embeds in a page: an HTML block (your own HTML, CSS and JavaScript: a widget, a diagram, a mini game), a
// video (a file in the collection, or YouTube/Vimeo) and a PDF (rendered here, page by page, with selectable
// text). The HTML runs in a sandboxed frame with an opaque origin: it can't read the app, its data or its API.
import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy, RenderTask, TextLayer } from "pdfjs-dist";
import { toast } from "sonner";
import { ChevronRight, Code2, Download, FileText, Film, Maximize2, Menu, Minimize2, Minus, Play, Plus, RotateCw } from "lucide-react";
import { api } from "@/lib/api";
import { withBase } from "@/lib/router";
import { currentFrameNonce, stampScriptNonce } from "@/lib/frame-nonce";
import { isLocal, withApiToken } from "@/lib/transport";
import { etudeDownload, useEtudeSrc } from "@/lib/local-url";
import { pageScheme, THEME_EVENT, useScheme } from "@/lib/theme";
import { AnyCodeEditor } from "@/components/live-editor";
import { RESIZE_ATTRS, useResizable } from "./note-resize";
import { NoteAudio } from "./note-audio";
import { cn } from "@/lib/utils";
import { cssZoom, PaneIdCtx, useOwnZoom, zoomKey } from "@/lib/pane-zoom";
import { startElementScrollRestore, tabScroll } from "@/lib/tab-scroll";
import { connectMidi, subscribeMidi } from "@/lib/midi";
import { isShellMoving, onShellMotion } from "@/lib/shell-motion";
import { t as tr, useI18n } from "@/lib/i18n";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    noteEmbeds: {
      insertHtmlBlock: () => ReturnType;
      insertVideo: (attrs?: { src?: string | null }) => ReturnType;
      insertPdf: (attrs?: { src?: string | null; name?: string | null }) => ReturnType;
    };
  }
}

// ------------------------------------------------------------------ HTML / mini game

const STARTER = `<div class="box">
  <p>Clicks: <b id="n">0</b></p>
  <button id="b">Click me</button>
</div>

<style>
  .box { padding: 18px; text-align: center; font-family: var(--font-sans); }
  button { padding: 8px 16px; border-radius: 8px; border: 1px solid var(--border); background: var(--card); color: var(--foreground); cursor: pointer; }
</style>

<script>
  let clicks = 0;
  document.getElementById("b").onclick = () => {
    document.getElementById("n").textContent = ++clicks;
  };
</script>
`;

const THEME_VARS = ["--background", "--foreground", "--card", "--card-foreground", "--popover", "--popover-foreground", "--muted", "--muted-foreground", "--secondary", "--secondary-foreground", "--border", "--input", "--primary", "--primary-foreground", "--accent", "--accent-foreground", "--success", "--warning", "--danger", "--highlight", "--radius", "--font-sans", "--font-mono"];

function readThemeSnapshot(): { scheme: string; vars: Record<string, string> } {
  const cs = getComputedStyle(document.documentElement);
  const vars: Record<string, string> = {};
  for (const v of THEME_VARS) {
    const val = cs.getPropertyValue(v).trim();
    if (val) vars[v] = val;
  }
  const hl = cs.getPropertyValue("--card-highlight").trim();
  if (hl) vars["--highlight"] = hl;
  return { scheme: pageScheme(), vars };
}

function themeCss(snap = readThemeSnapshot()): string {
  const decls = Object.entries(snap.vars).map(([k, x]) => `${k}:${x}`).join(";");
  return `:root{color-scheme:${snap.scheme};${decls}}`;
}

/**
 * Injects `inject` at the start of the first real `<head>` in a full HTML document, skipping HTML
 * comments (`<!-- ... -->`, `<!-->`, `<!--->`, `--!>`), declarations/DOCTYPEs, and quoted attribute
 * values. If any non-`<html>` content/element (such as `<script>`, `<style>`, `<body>`, or text)
 * appears before `<head>`, inserts `<head>${inject}</head>` right after `<html>` (or returns `null`
 * so the caller wraps the document) so CSP is never placed inside a comment or after executable markup.
 */
export function injectHtmlHead(src: string, inject: string): string | null {
  const len = src.length;
  let i = 0;
  let htmlOpenEnd = -1;
  while (i < len) {
    const lt = src.indexOf("<", i);
    if (lt < 0) break;
    // Non-whitespace text before <head> implicitly opens <body> in HTML5; stop looking for <head>.
    if (src.slice(i, lt).trim().length > 0) break;
    // HTML comments: <!-- ... -->, <!-- ... --!>, <!-->, <!--->
    if (src.startsWith("<!--", lt)) {
      if (src.charCodeAt(lt + 4) === 62 /* > */) {
        i = lt + 5;
        continue;
      }
      if (src.startsWith("--->", lt + 2)) {
        i = lt + 6;
        continue;
      }
      const endRe = /--!?>/g;
      endRe.lastIndex = lt + 4;
      const m = endRe.exec(src);
      if (!m) break;
      i = m.index + m[0].length;
      continue;
    }
    const next = src.charCodeAt(lt + 1);
    // DOCTYPE, CDATA, bogus comment, or processing instruction
    if (next === 33 /* ! */ || next === 63 /* ? */) {
      if (src.startsWith("<![CDATA[", lt)) {
        const end = src.indexOf("]]>", lt + 9);
        if (end < 0) break;
        i = end + 3;
        continue;
      }
      const end = src.indexOf(">", lt + 2);
      if (end < 0) break;
      i = end + 1;
      continue;
    }
    let j = lt + 1;
    const isClose = next === 47 /* / */;
    if (isClose) j++;
    const nameStart = j;
    while (j < len) {
      const c = src.charCodeAt(j);
      if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 45) j++;
      else break;
    }
    if (j === nameStart) break;
    const tagName = src.slice(nameStart, j).toLowerCase();
    // Advance to the real closing `>` of the tag while respecting single/double quoted attribute values.
    let quote = 0;
    while (j < len) {
      const c = src.charCodeAt(j);
      if (quote) {
        if (c === quote) quote = 0;
      } else if (c === 34 /* " */ || c === 39 /* ' */) {
        quote = c;
      } else if (c === 62 /* > */) {
        break;
      }
      j++;
    }
    if (j >= len) break;
    const tagEnd = j + 1;
    if (!isClose && tagName === "html") {
      if (htmlOpenEnd < 0) htmlOpenEnd = tagEnd;
      i = tagEnd;
      continue;
    }
    if (!isClose && tagName === "head") {
      return src.slice(0, tagEnd) + inject + src.slice(tagEnd);
    }
    // Any other tag (including <script>, <style>, <body>, <img>, etc.) before <head> implicitly starts
    // document head/body in HTML5, so never skip past it to a later <head>.
    break;
  }
  if (htmlOpenEnd >= 0) {
    return src.slice(0, htmlOpenEnd) + `<head>${inject}</head>` + src.slice(htmlOpenEnd);
  }
  return null;
}

/** The document an HTML block runs as: the app's colours and fonts as CSS variables, live theme updates
 * over postMessage, and a little script that tells the page how tall it is. */
export function htmlDoc(src: string, head = ""): string {
  const rawOrigin = typeof location !== "undefined" ? location.origin : "http://localhost";
  const safeOrigin = /^https?:\/\/[^\s;,'"]+$/i.test(rawOrigin) ? rawOrigin : "";
  const origin = safeOrigin || "http://localhost";
  const widgetPath = withBase("/etude-widgets/");
  const widgetRuntimeSrc = safeOrigin ? ` ${safeOrigin}${widgetPath}` : "";
  const baseHref = `${origin}${withBase("/")}`;
  const csp = [
    "default-src 'none'",
    `script-src 'unsafe-inline' 'unsafe-eval' https: blob: data:${widgetRuntimeSrc}`,
    "style-src 'unsafe-inline' https:",
    `img-src data: blob: https: ${origin}`,
    `media-src data: blob: https: ${origin}`,
    `font-src data: https: ${origin}`,
    "connect-src https:",
    "worker-src blob:",
  ].join("; ");
  const snap = typeof document !== "undefined" ? readThemeSnapshot() : { scheme: "light", vars: {} };
  const normalizedSrc =
    widgetPath !== "/etude-widgets/"
      ? src.replace(/(<script\b[^>]*\bsrc\s*=\s*["'])\/etude-widgets\//gi, `$1${widgetPath}`)
      : src;
  const fullDoc = /^\s*<!doctype\b|^\s*<html\b/i.test(normalizedSrc);
  const baseBodyCss = fullDoc ? "" : "html,body{margin:0;background:transparent;color:var(--foreground);font-family:var(--font-sans);font-size:15px;line-height:1.5}";
  const themeBridge = `<script>(()=>{const set=(vars,scheme)=>{let el=document.getElementById("etude-host-theme");if(!el){el=document.createElement("style");el.id="etude-host-theme";(document.head||document.documentElement).prepend(el)}const d=Object.entries(vars||{}).filter(([k,v])=>typeof k==="string"&&k.startsWith("--")&&typeof v==="string").map(([k,v])=>k+":"+v).join(";");const sc=scheme==="light"?"light":"dark";el.textContent=":root{color-scheme:"+sc+";"+d+"}";document.documentElement.dataset.etudeHost="1";document.documentElement.dataset.etudeScheme=sc;window.dispatchEvent(new CustomEvent("etude:theme",{detail:{scheme:sc,vars:vars||{}}}))};document.documentElement.dataset.etudeHost="1";document.documentElement.dataset.etudeScheme=${JSON.stringify(snap.scheme)};addEventListener("message",(e)=>{if(e.data&&e.data.etudeTheme===1)set(e.data.vars,e.data.colorScheme)})})()</script>`;
  // Its height, and how wide its content is against the frame (`min` is a width the page asked for itself, with
  // <meta name="etude-min-width" content="640">; 0 never shrinks it), so a page too narrow for it can show it as a
  // picture instead.
  const size = `<script>(()=>{const m=()=>{const t=document.querySelector('meta[name="etude-min-width"]'),n=t?Number(t.content):NaN;return n>=0?n:null};const s=()=>{if(innerWidth===0)return;const d=document.documentElement,b=document.body;const h=Math.ceil(Math.max(d.getBoundingClientRect().height,b?b.getBoundingClientRect().height:0));if(h<=0)return;parent.postMessage({etudeEmbed:1,height:h,width:d.scrollWidth,view:innerWidth,min:m()},"*")};const ro=new ResizeObserver(s);ro.observe(document.documentElement);const ob=()=>{if(document.body)ro.observe(document.body);s()};if(document.readyState==="loading")addEventListener("DOMContentLoaded",ob);else ob();addEventListener("load",()=>{ob();setTimeout(s,400);setTimeout(s,1500)});s()})()</script>`;
  const inject = `<meta http-equiv="Content-Security-Policy" content="${csp}"><base href="${baseHref}"><style id="etude-host-theme">${themeCss(snap)}</style>${baseBodyCss ? `<style>${baseBodyCss}</style>` : ""}${themeBridge}${size}${head}`;
  if (fullDoc) {
    const cleaned = normalizedSrc.replace(/<meta[^>]+http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi, "").replace(/<base\b[^>]*>/gi, "");
    const injected = injectHtmlHead(cleaned, inject);
    if (injected !== null) return injected;
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${inject}</head><body>${cleaned}</body></html>`;
  }
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${inject}</head><body>${normalizedSrc}</body></html>`;
}

/** Remember last measured height per widget HTML so remounting a note/chat starts at the real height without jumping. */
const frameHeightCache = new Map<string, number>();
function heightKeyOf(html: string, head = ""): string {
  let h = 2166136261;
  for (let i = 0; i < html.length; i++) h = Math.imul(h ^ html.charCodeAt(i), 16777619);
  for (let i = 0; i < head.length; i++) h = Math.imul(h ^ head.charCodeAt(i), 16777619);
  return `${html.length}:${head.length}:${(h >>> 0).toString(36)}`;
}
function rememberFrameHeight(key: string, height: number) {
  frameHeightCache.delete(key);
  frameHeightCache.set(key, height);
  while (frameHeightCache.size > 200) frameHeightCache.delete(frameHeightCache.keys().next().value!);
}

function useFrameDoc(html: string, key: number, head = "") {
  const [url, setUrl] = useState<{ src?: string; srcDoc?: string } | null>(() => {
    if (!isLocal()) return null;
    return { srcDoc: stampScriptNonce(htmlDoc(html, head), currentFrameNonce()) };
  });
  const mounted = useRef(false);
  useEffect(() => {
    const doc = htmlDoc(html, head);
    // In serverless/mobile builds `src/browser/csp-boot.js` installs a nonce-only script policy that
    // srcDoc iframes inherit, so stamp the page nonce onto every `<script>` tag before mounting.
    // With a local server, a srcDoc frame would inherit `script-src 'self'` with no nonce, so the
    // server serves the sandboxed document from its own `/frame-doc` URL instead.
    if (isLocal()) {
      mounted.current = true;
      return void setUrl({ srcDoc: stampScriptNonce(doc, currentFrameNonce()) });
    }
    let live = true;
    const load = () => void api.frameDoc(doc).then((j) => live && setUrl({ src: j.url })).catch(() => live && setUrl(null));
    // First mount loads immediately; subsequent HTML changes while mounted (live editing code) debounce 120ms.
    if (!mounted.current) {
      mounted.current = true;
      load();
      return () => {
        live = false;
      };
    }
    const t = setTimeout(load, 120);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [html, key, head]);
  return url;
}

/**
 * Your own HTML running sandboxed, as tall as its content (or `height` when set). Used by the HTML block and by
 * web files, through a portal and open full. `run` restarts it from the beginning.
 */
export function HtmlFrame({ html, run = 0, height, title, className, minHeight = 40, head, onMessage, onSize, style }: { html: string; run?: number; height?: number | null; title?: string; className?: string; minHeight?: number; /** Extra markup for the frame's head (a host's own bridge script). */ head?: string; /** Anything else the frame posts with `etudeEmbed: 1`. */ onMessage?(data: Record<string, unknown>): void; /** Each size the frame reports. */ onSize?(size: FrameSize): void; /** Laid over the frame's own size. */ style?: CSSProperties }) {
  const { t } = useI18n();
  const frameTitle = title ?? t("notes.editor.portal.defaultTitle");
  const scheme = useScheme();
  const hKey = useMemo(() => heightKeyOf(html, head), [html, head]);
  const cachedHeight = frameHeightCache.get(hKey);
  const [h, setH] = useState(() => cachedHeight ?? 160);
  const hKeyRef = useRef(hKey);
  hKeyRef.current = hKey;
  useEffect(() => {
    const next = frameHeightCache.get(hKey);
    if (next != null) setH(next);
  }, [hKey]);
  const frame = useRef<HTMLIFrameElement>(null);
  const doc = useFrameDoc(html, run, head);
  const heard = useRef({ onMessage, onSize });
  heard.current = { onMessage, onSize };
  const pushTheme = useCallback(() => {
    const win = frame.current?.contentWindow;
    if (!win) return;
    const snap = readThemeSnapshot();
    win.postMessage({ etudeTheme: 1, vars: snap.vars, colorScheme: snap.scheme }, "*");
  }, []);
  useEffect(() => {
    window.addEventListener(THEME_EVENT, pushTheme);
    return () => window.removeEventListener(THEME_EVENT, pushTheme);
  }, [pushTheme]);
  useEffect(() => {
    let midiUnsub: (() => void) | null = null;
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.data?.etudeEmbed !== 1) return;
      if (e.data.midi === "connect") {
        if (!midiUnsub) {
          midiUnsub = subscribeMidi({
            onState: (s) => frame.current?.contentWindow?.postMessage({ etudeEmbed: 1, midiState: s }, "*"),
            onMessage: (data, input) => frame.current?.contentWindow?.postMessage({ etudeEmbed: 1, midiMessage: { data, input } }, "*"),
          });
        }
        void connectMidi().then((s) => frame.current?.contentWindow?.postMessage({ etudeEmbed: 1, midiState: s }, "*"));
      } else if (e.data.midi === "disconnect") {
        midiUnsub?.();
        midiUnsub = null;
      } else if (typeof e.data.height === "number" && e.data.height > 0 && e.data.view !== 0) {
        const nextHeight = Math.max(minHeight, Math.min(2400, e.data.height));
        rememberFrameHeight(hKeyRef.current, nextHeight);
        setH(nextHeight);
        heard.current.onSize?.({ ...e.data, height: nextHeight });
      } else if (typeof e.data.height !== "number") heard.current.onMessage?.(e.data);
    };
    window.addEventListener("message", on);
    return () => {
      midiUnsub?.();
      midiUnsub = null;
      window.removeEventListener("message", on);
    };
  }, [minHeight]);
  return doc ? (
    <iframe key={`${doc.src ?? ""}${run}`} ref={frame} onLoad={pushTheme} sandbox="allow-scripts allow-pointer-lock" src={doc.src} srcDoc={doc.srcDoc} title={frameTitle} className={cn("note-embed-frame note-cards-frame", className)} style={{ height: height ?? h, colorScheme: scheme, ...style }} />
  ) : cachedHeight != null ? (
    <div style={{ height: height ?? h }} aria-hidden />
  ) : (
    <div className="px-4 py-3 text-[13px] text-muted-foreground" style={{ height: height ?? h }}>{t("notes.editor.common.loading")}</div>
  );
}

// ------------------------------------------------------------------ a widget's room: full screen, and a picture of it when the page is too narrow

/** What a widget's frame says about its size: its height, its content's width against the frame's, and the width
 * it asked for, if it did (see `htmlDoc`). */
export interface FrameSize {
  height: number;
  width?: number;
  view?: number;
  min?: number | null;
}

/** Content this much wider than its frame needs the room; a few pixels over (a 100% box with padding) doesn't. */
const overflows = (s: FrameSize) => !!s.width && !!s.view && s.width - s.view > Math.max(40, s.view * 0.08);
/** Narrower than this, a widget that didn't ask for a width of its own is too squeezed to use: it shows as a picture. */
const MIN_WIDTH = 420;
/** The tallest and shortest a picture of a widget gets in the page (a short one sits in the middle, with room for ▶). */
const THUMB_MAX = 420;
const THUMB_MIN = 128;

/**
 * A widget in a page (an HTML block, a portal onto a web file) can go full screen. And when its block is narrower
 * than the widget needs (MIN_WIDTH, or the `etude-min-width` it asked for, or more if its content spills out of the
 * frame), the block shows the widget at the width it needs, scaled down, with ▶ to open it full screen. It's the same
 * frame the whole time and only its box changes, so the widget keeps its state through every switch. `reset` (the
 * HTML, a rerun) forgets what it said; `hold` keeps it live (its code is open beside it).
 */
export function useWidgetRoom(box: RefObject<HTMLElement | null>, reset: unknown, hold = false) {
  const [boxW, setBoxW] = useState(0);
  const [asked, setAsked] = useState<number | null>(null);
  const [spill, setSpill] = useState(0);
  const [height, setHeight] = useState(160);
  const [here, setHere] = useState(false);
  const [real, setReal] = useState(false);
  const [overlay, setOverlay] = useState(false);
  const [unzoom, setUnzoom] = useState(1);
  const full = real || overlay;
  const need = Math.max(asked ?? MIN_WIDTH, spill);
  // The width it really can't do without: full screen on a screen narrower than that (a phone) scales it to fit.
  const floor = Math.max(asked ?? 0, spill);
  const thumb = !full && !here && !hold && need > 0 && boxW > 0 && need > boxW + 1;
  const now = useRef({ thumb, full });
  now.current = { thumb, full };

  useEffect(() => (setAsked(null), setSpill(0), setHere(false)), [reset]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [box]);
  useEffect(() => {
    const on = () => setReal(!!box.current && document.fullscreenElement === box.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, [box]);
  // Our own full screen (where the browser has none, like an iPhone) leaves with Esc too.
  useEffect(() => {
    if (!overlay) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), setOverlay(false));
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [overlay]);

  const onSize = useCallback((s: FrameSize) => {
    setHeight(s.height);
    if (typeof s.min === "number") setAsked(s.min);
    // Only the widget in the page says it needs more room: in its picture or full screen it has the room.
    if (!now.current.thumb && !now.current.full && overflows(s)) setSpill((n) => Math.max(n, s.width ?? 0));
  }, []);

  const toggle = useCallback(() => {
    const el = box.current;
    if (!el) return;
    if (document.fullscreenElement === el) return void document.exitFullscreen().catch(() => {});
    if (overlay) return setOverlay(false);
    // A zoomed pane (Ctrl −) would zoom the full screen too: it opens at the widget's own size.
    const z = (el.parentElement as (HTMLElement & { currentCSSZoom?: number }) | null)?.currentCSSZoom ?? 1;
    setUnzoom(z > 0 ? 1 / z : 1);
    if (document.fullscreenEnabled && el.requestFullscreen) el.requestFullscreen().catch(() => setOverlay(true));
    else setOverlay(true);
  }, [box, overlay]);

  return { full, overlay, thumb, need, floor, boxW, height, onSize, toggle, showHere: () => setHere(true), zoom: full && unzoom !== 1 ? unzoom : undefined };
}
export type WidgetRoom = ReturnType<typeof useWidgetRoom>;

/** The full screen button for a widget block's toolbar. */
export function FullButton({ room }: { room: WidgetRoom }) {
  const { t } = useI18n();
  return (
    <button type="button" onClick={room.toggle} className="note-cards-btn" title={room.full ? t("notes.editor.common.backIntoPageEsc", { key: "Esc" }) : t("notes.editor.common.fullScreen")} aria-label={room.full ? t("notes.editor.common.backIntoPage") : t("notes.editor.common.fullScreen")}>
      {room.full ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
    </button>
  );
}

/** A widget's frame in its block: live, as a picture with ▶, or filling the screen. `height` is one the block was
 * given (the resize handle). */
export function WidgetFrame({ room, html, run, height, title }: { room: WidgetRoom; html: string; run: number; height?: number | null; title: string }) {
  const { t, fmtNumber } = useI18n();
  const natural = height ?? room.height;
  // Full screen keeps the widget off the screen's edges: 16 px on a phone, up to 48 on a big screen.
  const pad = room.full ? Math.round(Math.max(16, Math.min(48, room.boxW * 0.03))) : 0;
  const room_w = room.boxW - 2 * pad;
  // Full screen on a screen still narrower than the widget (a phone) shows all of it, scaled to the width.
  const squeezed = room.full && room.floor > 0 && room_w > 0 && room.floor > room_w + 1;
  const scale = room.thumb ? room.boxW / room.need : squeezed ? room_w / room.floor : 1;
  const shown = Math.round(natural * scale);
  const boxH = Math.max(THUMB_MIN, Math.min(shown, THUMB_MAX));
  const style: CSSProperties | undefined = room.full
    ? squeezed
      ? { position: "absolute", left: pad, top: pad, width: room.floor, height: `calc((100% - ${2 * pad}px) / ${scale})`, transform: `scale(${scale})`, transformOrigin: "0 0", transition: "none" }
      : { height: "100%", transition: "none" }
    : room.thumb
      ? { position: "absolute", left: 0, top: Math.max(0, (boxH - shown) / 2), width: room.need, height: natural, transform: `scale(${scale})`, transformOrigin: "0 0", pointerEvents: "none", transition: "none" }
      : undefined;
  return (
    <div className={cn("note-widget-box", room.thumb && "is-thumb")} style={room.thumb ? { height: boxH } : room.full ? { padding: pad, boxSizing: "border-box" } : undefined}>
      <HtmlFrame html={html} run={run} height={height} title={title} onSize={room.onSize} style={style} />
      {room.thumb && (
        <div className="note-widget-thumb" contentEditable={false}>
          <button type="button" className="note-widget-play" onClick={room.toggle} title={t("notes.editor.embed.openFullScreen", { title })} aria-label={t("notes.editor.embed.openFullScreen", { title })}>
            <Play className="size-5" fill="currentColor" />
          </button>
          <button type="button" className="note-widget-here" onClick={room.showHere} title={t("notes.editor.embed.showHereTitle", { needed: fmtNumber(Math.round(room.need)), available: fmtNumber(Math.round(room.boxW)) })}>
            {t("notes.editor.embed.showHere")}
          </button>
        </div>
      )}
    </div>
  );
}

function HtmlView({ node, updateAttributes, deleteNode, selected, editor }: NodeViewProps) {
  const { t } = useI18n();
  const editable = editor.isEditable;
  const saved = String(node.attrs.html ?? "");
  const [editing, setEditing] = useState(() => editable && !saved.trim());
  const savedRef = useRef(saved);
  const [draft, setDraft] = useState(saved || STARTER);
  const [shown, setShown] = useState(saved || STARTER);
  const [run, setRun] = useState(0);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const dirtyRef = useRef(false);
  const rs = useResizable(node.attrs, (a) => editable && updateAttributes(a));
  const room = useWidgetRoom(rs.box, `${shown}${run}`, editing);
  const flushDraft = useCallback((preview: boolean) => {
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    if (preview) setShown(draftRef.current);
  }, []);
  useEffect(() => {
    if (!editable) setEditing(false);
  }, [editable]);
  // The document always has the latest edit. Only restarting the preview is debounced.
  useEffect(() => {
    if (!editable || !dirtyRef.current) return;
    const tm = setTimeout(() => flushDraft(true), 450);
    return () => clearTimeout(tm);
  }, [editable, draft, flushDraft]);
  useEffect(() => {
    if (saved === savedRef.current) return;
    savedRef.current = saved;
    if (saved !== draftRef.current) {
      flushDraft(false);
      draftRef.current = saved;
      setShown(saved);
      setDraft(saved);
    }
  }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <NodeViewWrapper ref={rs.box} className={cn("note-embed note-html", selected && "is-on", rs.resizing && "is-resizing", room.overlay && "is-full")} style={{ width: rs.width ?? undefined, zoom: room.zoom }} data-drag-handle="">
      <div className="note-embed-head" contentEditable={false}>
        <span className="flex min-w-0 items-center gap-2">
          <Code2 className="size-3.5" />
          <span className="truncate">HTML</span>
        </span>
        <span className="flex shrink-0 items-center gap-0.5">
          <button type="button" onClick={() => setRun((r) => r + 1)} className="note-cards-btn" title={t("notes.editor.embed.runAgainTitle")}>
            <RotateCw className="size-3.5" />
          </button>
          <FullButton room={room} />
          {editable && (
            <button
              type="button"
              onClick={() => {
                if (editing) {
                  flushDraft(true);
                  setEditing(false);
                } else {
                  setEditing(true);
                }
              }}
              className="note-cards-btn"
            >
              {editing ? t("notes.editor.common.done") : t("notes.editor.common.edit")}
            </button>
          )}
          {editable && <button type="button" onClick={() => deleteNode()} className="note-cards-btn" title={t("notes.editor.common.remove")}>✕</button>}
        </span>
      </div>
      {editing && editable && (
        <div className="note-embed-code" contentEditable={false} onKeyDown={(e) => e.stopPropagation()} onPaste={(e) => e.stopPropagation()}>
          <AnyCodeEditor
            value={draft}
            onChange={(v) => {
              if (!editor.isEditable || editor.isDestroyed) return;
              draftRef.current = v;
              dirtyRef.current = true;
              setDraft(v);
              updateAttributes({ html: v });
            }}
            language="html"
            minLines={8}
            className="px-1 py-1"
          />
        </div>
      )}
      <WidgetFrame room={room} html={shown} run={run} height={rs.height} title={t("notes.editor.embed.htmlBlockTitle")} />
      {editable && rs.handles}
    </NodeViewWrapper>
  );
}

// ------------------------------------------------------------------ video

/** A YouTube or Vimeo address as the player to embed, or null. */
export function videoPlayer(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") id = u.searchParams.get("v") ?? (/^\/(embed|shorts|live)\/([\w-]+)/.exec(u.pathname)?.[2] ?? null);
  if (id && /^[\w-]{6,20}$/.test(id)) {
    const t = Number.parseInt(u.searchParams.get("t") ?? u.searchParams.get("start") ?? "", 10);
    return `https://www.youtube-nocookie.com/embed/${id}${t > 0 ? `?start=${t}` : ""}`;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const v = /(\d{6,12})/.exec(u.pathname)?.[1];
    if (v) return `https://player.vimeo.com/video/${v}`;
  }
  return null;
}

function Pick({ accept, kind, onFile, onUrl, hint }: { accept: string; kind: "video" | "document"; onFile(f: File): void; onUrl?(u: string): boolean; hint: string }) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [url, setUrl] = useState("");
  return (
    <div className="note-embed-empty" contentEditable={false} onKeyDown={(e) => e.stopPropagation()}>
      <button
        type="button"
        className={cn("note-embed-drop", over && "is-over")}
        onClick={() => input.current?.click()}
        onDragOver={(e) => (e.preventDefault(), e.stopPropagation(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) onFile(f);
        }}
      >
        {kind === "video" ? <Film className="size-5" /> : <FileText className="size-5" />}
        <span>{hint}</span>
      </button>
      <input ref={input} type="file" accept={accept} className="hidden" onChange={(e) => (e.target.files?.[0] && onFile(e.target.files[0]), (e.target.value = ""))} />
      {onUrl && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!onUrl(url)) toast.error(t("notes.editor.embed.invalidVideoUrl"));
          }}
        >
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={t("notes.editor.embed.videoUrlPlaceholder")} aria-label={t("notes.editor.embed.videoUrlAria")} className="note-cards-input" />
          <button type="submit" disabled={!url.trim()} className="lib-raised h-9 shrink-0 rounded-[8px] px-3 text-[13px] font-[600] disabled:opacity-50">{t("notes.editor.embed.embedButton")}</button>
        </form>
      )}
    </div>
  );
}

async function upload(f: File, want: "video" | "document"): Promise<{ url: string; name: string } | null> {
  const toastId = toast.loading(tr("notes.editor.embed.addingFile", { name: f.name }));
  try {
    const m = await api.uploadMedia(f);
    if (m.kind !== want) throw new Error(want === "video" ? tr("notes.editor.embed.notVideoError") : tr("notes.editor.embed.notPdfError"));
    toast.dismiss(toastId);
    return { url: m.url, name: f.name };
  } catch (e) {
    toast.error(tr("notes.editor.common.addFileError", { name: f.name, error: (e as Error).message }), { id: toastId });
    return null;
  }
}

function VideoView({ node, updateAttributes, deleteNode, selected, editor, getPos }: NodeViewProps) {
  const { t } = useI18n();
  const editable = editor.isEditable;
  const src = (node.attrs.src as string | null) ?? null;
  const player = src ? videoPlayer(src) : null;
  const file = src && !player && /^\/media\/files\//.test(src) ? src : null;
  const local = useEtudeSrc(file);
  // Only the width: a video keeps its own shape.
  const rs = useResizable(node.attrs, (a) => editable && a.width !== undefined && updateAttributes({ width: a.width }));
  return (
    <NodeViewWrapper ref={rs.box} className={cn("note-embed note-video-box", selected && "is-on", rs.resizing && "is-resizing")} style={{ width: rs.width ?? undefined }} data-drag-handle="">
      {!src ? (
        <>
          <div className="note-embed-head" contentEditable={false}>
            <span className="flex items-center gap-2"><Film className="size-3.5" /> {t("notes.editor.embed.video")}</span>
            {editable && <button type="button" onClick={() => deleteNode()} className="note-cards-btn" title={t("notes.editor.common.remove")}>✕</button>}
          </div>
          {editable ? (
            <Pick
              accept="video/*"
              kind="video"
              hint={t("notes.editor.embed.dropVideoHint")}
              onFile={async (f) => {
                const m = await upload(f, "video");
                if (m && editor.isEditable && !editor.isDestroyed) updateAttributes({ src: m.url });
              }}
              onUrl={(u) => {
                if (!videoPlayer(u)) return false;
                updateAttributes({ src: u.trim() });
                return true;
              }}
            />
          ) : (
            <div className="px-4 py-3 text-[13px] text-muted-foreground" contentEditable={false}>{t("notes.editor.embed.noVideo")}</div>
          )}
        </>
      ) : player ? (
        <div className="note-yt" contentEditable={false}>
          <iframe src={player} title={t("notes.editor.embed.video")} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
        </div>
      ) : file && (node.attrs.audio === true || /\.(?:mp3|wav|ogg|flac|m4a|aac)$/i.test(file)) ? (
        <NoteAudio key={file} src={local} file={file} editor={editor} getPos={getPos} />
      ) : (
        <video src={local} controls preload="metadata" className="note-video" contentEditable={false} />
      )}
      {editable && src && rs.handles}
    </NodeViewWrapper>
  );
}

// ------------------------------------------------------------------ PDF

type Outline = Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>;
type Pdfjs = typeof import("pdfjs-dist");
let pdfjsPromise: Promise<Pdfjs> | null = null;
function loadPdfjs(): Promise<Pdfjs> {
  return (pdfjsPromise ??= Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")])
    .then(([p, w]) => {
      p.GlobalWorkerOptions.workerSrc = w.default;
      return p;
    })
    .catch((err) => {
      pdfjsPromise = null;
      throw err;
    }));
}

/** Starts loading a PDF, with the fonts, character maps and decoders Etude serves itself. */
function openPdf(pdfjs: Pdfjs, url: string): PDFDocumentLoadingTask {
  const origin = location.origin;
  // pdf.js no longer declares `isEvalSupported`; it stays off for any build that still reads it.
  const options = { url: withApiToken(url), isEvalSupported: false, standardFontDataUrl: `${origin}/runtime/pdfjs/standard_fonts/`, cMapUrl: `${origin}/runtime/pdfjs/cmaps/`, cMapPacked: true, wasmUrl: `${origin}/runtime/pdfjs/wasm/` };
  return pdfjs.getDocument(options);
}

/** Destroys a PDF through its loading task, which also stops a load still under way. */
function destroyPdf(doc?: PDFDocumentProxy | null, task?: PDFDocumentLoadingTask | null) {
  const p = task?.destroy() ?? doc?.loadingTask.destroy();
  void Promise.resolve(p).catch(() => {});
}

/** A PDF's first page drawn into a canvas `width` CSS pixels wide (the start page's cards). */
export async function pdfFirstPage(url: string, width: number): Promise<HTMLCanvasElement> {
  const pdfjs = await loadPdfjs();
  const task = openPdf(pdfjs, url);
  const doc = await task.promise;
  try {
    const page = await doc.getPage(1);
    const vp = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const c = document.createElement("canvas");
    c.width = Math.floor(vp.width * dpr);
    c.height = Math.floor(vp.height * dpr);
    await page.render({ canvas: c, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined }).promise;
    return c;
  } finally {
    destroyPdf(doc, task);
  }
}

/**
 * Tracks a PDF container's visual width (for smooth box sizing) separately from its settled
 * rasterization width (frozen during shell motion or active resizes for 150ms) so sidebar
 * animations never cancel and re-rasterize 3× DPR canvases mid-flight.
 */
function useSettledPdfWidth(ref: RefObject<HTMLDivElement | null>, fallback: number, dep?: unknown) {
  const [visualWidth, setVisualWidth] = useState(fallback);
  const [rasterWidth, setRasterWidth] = useState(fallback);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let latest = el.clientWidth > 0 ? Math.round(el.clientWidth) : fallback;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let raf = 0;
    let initialized = el.clientWidth > 0;
    if (initialized) {
      setVisualWidth(latest);
      if (!isShellMoving()) setRasterWidth(latest);
    }

    const commitRaster = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (!isShellMoving() && latest > 0) {
        setRasterWidth((prev) => (prev === latest ? prev : latest));
      }
    };

    const scheduleSettle = () => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(commitRaster, 150);
    };

    const onResize = (wRaw: number) => {
      const w = Math.round(wRaw);
      if (w <= 0) return;
      latest = w;
      if (!initialized) {
        initialized = true;
        setVisualWidth(w);
        if (!isShellMoving()) setRasterWidth(w);
        else scheduleSettle();
        return;
      }
      if (!raf) {
        raf = requestAnimationFrame(() => {
          raf = 0;
          setVisualWidth((prev) => (prev === latest ? prev : latest));
        });
      }
      if (!isShellMoving()) scheduleSettle();
    };

    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentBoxSize?.[0]?.inlineSize ?? el.clientWidth;
      onResize(w);
    });
    ro.observe(el);
    const offMotion = onShellMotion((moving) => {
      if (!moving) commitRaster();
    });

    return () => {
      if (raf) cancelAnimationFrame(raf);
      if (timer !== null) clearTimeout(timer);
      ro.disconnect();
      offMotion();
    };
  }, [ref, fallback, dep]);

  return { visualWidth, rasterWidth };
}

function PdfPage({ doc, n, scale, rasterScale, pdfjs, ratio, base = 612 }: { doc: PDFDocumentProxy; n: number; scale: number; rasterScale?: number; pdfjs: Pdfjs; ratio: number; base?: number }) {
  const targetRasterScale = rasterScale ?? scale;
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [size, setSize] = useState<{ w: number; h: number; atScale: number } | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => setVisible(es.some((e) => e.isIntersecting)), { rootMargin: "600px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!box.current) return;
    if (!visible) {
      // Keep text searchable, but release the full-resolution bitmap outside the overscan area.
      const canvas = box.current.querySelector("canvas");
      if (canvas) {
        canvas.width = canvas.height = 0;
        canvas.remove();
      }
      return;
    }
    let live = true;
    let task: RenderTask | null = null;
    let text: TextLayer | null = null;
    void (async () => {
      let page: PDFPageProxy;
      try {
        page = await doc.getPage(n);
      } catch {
        return;
      }
      if (!live) return;
      const vp = page.getViewport({ scale: targetRasterScale });
      setSize({ w: vp.width, h: vp.height, atScale: targetRasterScale });
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(vp.width * dpr);
      canvas.height = Math.floor(vp.height * dpr);
      canvas.style.width = "100%";
      canvas.style.height = "100%";
      task = page.render({ canvas, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
      try {
        await task.promise;
      } catch {
        return;
      }
      if (!live || !box.current) return;
      const layer = document.createElement("div");
      layer.className = "textLayer";
      layer.style.setProperty("--total-scale-factor", String(targetRasterScale));
      box.current.replaceChildren(canvas, layer);
      text = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport: vp });
      await text.render().catch(() => {});
    })();
    return () => {
      live = false;
      task?.cancel?.();
      text?.cancel?.();
    };
  }, [visible, doc, n, targetRasterScale, pdfjs]);
  const w = size ? (size.w * scale) / size.atScale : Math.round(scale * base);
  const h = size ? (size.h * scale) / size.atScale : Math.round(w * ratio);
  return <div ref={box} className="note-pdf-page" style={{ width: w, height: h }} data-page={n} />;
}

const pdfMetaCache = new Map<string, { base: number; ratio: number }>();
function rememberPdfMeta(key: string, base: number, ratio: number) {
  pdfMetaCache.delete(key);
  pdfMetaCache.set(key, { base, ratio });
  while (pdfMetaCache.size > 64) {
    const oldest = pdfMetaCache.keys().next().value;
    if (oldest === undefined) break;
    pdfMetaCache.delete(oldest);
  }
}

// Turning a page only changes the page number, so the sheets themselves don't draw again.
const PdfSheet = memo(PdfPage);

/** The page a third of the way down the reader. Pages are in one column, so their edges are in order. */
export function pdfPageAt(el: HTMLElement): number | null {
  const sheets = el.getElementsByClassName("note-pdf-page") as HTMLCollectionOf<HTMLElement>;
  const line = el.scrollTop + el.clientHeight / 3;
  let lo = 0;
  let hi = sheets.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sheets[mid].offsetTop + sheets[mid].offsetHeight > line) hi = mid;
    else lo = mid + 1;
  }
  return lo < sheets.length ? Number(sheets[lo].dataset.page) : null;
}

/** Finds the page being read at most once a frame while scrolling. */
function usePageOnScroll(setAt: (n: number) => void) {
  const frame = useRef(0);
  useEffect(() => () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
  }, []);
  return useCallback((el: HTMLElement) => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const page = pdfPageAt(el);
      if (page !== null) setAt(page);
    });
  }, [setAt]);
}

function PdfView({ node, updateAttributes, deleteNode, selected, editor }: NodeViewProps) {
  const { t, fmtPercent } = useI18n();
  const editable = editor.isEditable;
  const src = (node.attrs.src as string | null) ?? null;
  const name = String(node.attrs.name ?? t("notes.editor.pdf.defaultFilename"));
  const url = useEtudeSrc(src);
  const rs = useResizable(node.attrs, (a) => editable && updateAttributes(a));
  const scroller = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<{ doc: PDFDocumentProxy; pdfjs: Pdfjs; base: number; ratio: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [at, setAt] = useState(1);
  const onPageScroll = usePageOnScroll(setAt);
  const { visualWidth: width, rasterWidth } = useSettledPdfWidth(scroller, 680, pdf);
  useEffect(() => {
    if (!url) return;
    let live = true;
    let task: PDFDocumentLoadingTask | null = null;
    let doc: PDFDocumentProxy | null = null;
    setPdf(null);
    setErr(null);
    void loadPdfjs()
      .then(async (pdfjs) => {
        if (!live) return;
        task = openPdf(pdfjs, url);
        const d = await task.promise;
        if (!live) {
          destroyPdf(d, task);
          return;
        }
        doc = d;
        const p1 = await d.getPage(1);
        if (!live) return;
        const vp = p1.getViewport({ scale: 1 });
        const ratio = vp.height / vp.width;
        if (src) rememberPdfMeta(src, vp.width, ratio);
        setPdf({ doc: d, pdfjs, base: vp.width, ratio });
      })
      .catch((e) => live && setErr(String(e?.message ?? e)));
    return () => {
      live = false;
      destroyPdf(doc, task);
    };
  }, [url]);
  const cachedMeta = src ? pdfMetaCache.get(src) : undefined;
  const effMeta = pdf ?? cachedMeta;
  const scale = effMeta ? Math.max(0.3, ((width - 24) / effMeta.base) * zoom) : 1;
  const rasterScale = effMeta ? Math.max(0.3, ((rasterWidth - 24) / effMeta.base) * zoom) : 1;
  const pages = pdf ? Array.from({ length: pdf.doc.numPages }, (_, i) => i + 1) : [];
  return (
    <NodeViewWrapper ref={rs.box} className={cn("note-embed note-pdf-box", selected && "is-on", rs.resizing && "is-resizing")} style={{ width: rs.width ?? undefined }} data-drag-handle="">
      <div className="note-embed-head" contentEditable={false}>
        <span className="flex min-w-0 items-center gap-2">
          <FileText className="size-3.5 shrink-0" />
          <span className="truncate">{src ? name : t("notes.editor.pdf.label")}</span>
          {pdf && <span className="shrink-0 font-normal tabular-nums">{at} / {pdf.doc.numPages}</span>}
        </span>
        <span className="note-pdf-bar shrink-0">
          {pdf && (
            <>
              <button type="button" className="note-cards-btn" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))} title={t("notes.editor.pdf.zoomOut")}><Minus className="size-3.5" /></button>
              <button type="button" className="note-cards-btn tabular-nums" onClick={() => setZoom(1)} title={t("notes.editor.pdf.fitWidth")}>{fmtPercent(zoom, { maximumFractionDigits: 0 })}</button>
              <button type="button" className="note-cards-btn" onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))} title={t("notes.editor.pdf.zoomIn")}><Plus className="size-3.5" /></button>
              {url && <a href={url.startsWith("blob:") && src ? src : url} download={name} onClick={etudeDownload} className="note-cards-btn flex items-center" title={t("notes.editor.pdf.download")}><Download className="size-3.5" /></a>}
            </>
          )}
          {editable && <button type="button" onClick={() => deleteNode()} className="note-cards-btn" title={t("notes.editor.common.remove")}>✕</button>}
        </span>
      </div>
      {!src ? (
        editable ? (
          <Pick
            accept="application/pdf,.pdf"
            kind="document"
            hint={t("notes.editor.pdf.dropHint")}
            onFile={async (f) => {
              const m = await upload(f, "document");
              if (m && editor.isEditable && !editor.isDestroyed) updateAttributes({ src: m.url, name: m.name });
            }}
          />
        ) : (
          <div className="px-4 py-3 text-[13px] text-muted-foreground" contentEditable={false}>{t("notes.editor.pdf.noPdf")}</div>
        )
      ) : err ? (
        <div className="px-4 py-3 text-[13px] text-[var(--danger)]">{t("notes.editor.pdf.openError", { error: err })}</div>
      ) : (
        <div
          ref={scroller}
          className="note-pdf"
          contentEditable={false}
          style={{ height: rs.height ?? (effMeta ? Math.min(Math.round(scale * effMeta.base * effMeta.ratio) + 26, Math.round(window.innerHeight * 0.8)) : 240) }}
          onScroll={(e) => onPageScroll(e.currentTarget)}
        >
          {pdf ? pages.map((n) => <PdfSheet key={n} doc={pdf.doc} n={n} scale={scale} rasterScale={rasterScale} pdfjs={pdf.pdfjs} ratio={pdf.ratio} base={pdf.base} />) : <div className="px-4 py-3 text-[13px] text-muted-foreground">{t("notes.editor.pdf.opening")}</div>}
        </div>
      )}
      {editable && src && rs.handles}
    </NodeViewWrapper>
  );
}

/** A PDF's table of contents (its bookmarks), each entry with the page it opens. */
type Section = { title: string; page: number | null; items: Section[] };
async function outlineOf(doc: PDFDocumentProxy): Promise<Section[]> {
  const raw = await doc.getOutline().catch(() => null);
  if (!raw?.length) return [];
  const walk = (items: Outline): Promise<Section[]> =>
    Promise.all(
      items.map(async (it) => {
        let page: number | null = null;
        try {
          let dest = it.dest;
          if (typeof dest === "string") dest = await doc.getDestination(dest);
          if (Array.isArray(dest)) page = typeof dest[0] === "number" ? dest[0] + 1 : (await doc.getPageIndex(dest[0])) + 1;
        } catch {}
        return { title: String(it.title ?? "").trim() || tr("notes.editor.common.untitled"), page, items: await walk(it.items ?? []) };
      }),
    );
  return walk(raw);
}
const flat = (xs: Section[], depth = 0, out: (Section & { depth: number })[] = []) => {
  for (const x of xs) out.push({ ...x, depth }), flat(x.items, depth + 1, out);
  return out;
};

/** A page as a small picture in the side panel, drawn once it scrolls into view. */
function PdfThumb({ doc, n, base, ratio, on, onPick }: { doc: PDFDocumentProxy; n: number; base: number; ratio: number; on: boolean; onPick(n: number): void }) {
  const { t, fmtNumber } = useI18n();
  const box = useRef<HTMLButtonElement>(null);
  const [seen, setSeen] = useState(false);
  const W = 132;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: "300px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!seen) return;
    let live = true;
    let task: RenderTask | null = null;
    void (async () => {
      let page: PDFPageProxy;
      try {
        page = await doc.getPage(n);
      } catch {
        return;
      }
      if (!live) return;
      const vp = page.getViewport({ scale: W / base });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const c = document.createElement("canvas");
      c.width = Math.floor(vp.width * dpr);
      c.height = Math.floor(vp.height * dpr);
      task = page.render({ canvas: c, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
      try {
        await task.promise;
      } catch {
        return;
      }
      if (live) box.current?.querySelector(".note-pdf-thumb-img")?.replaceChildren(c);
    })();
    return () => {
      live = false;
      task?.cancel?.();
    };
  }, [seen, doc, n, base]);
  return (
    <button ref={box} type="button" className={cn("note-pdf-thumb", on && "is-on")} onClick={() => onPick(n)} aria-label={t("notes.editor.pdf.pageAria", { n: fmtNumber(n) })} aria-current={on ? "page" : undefined} data-thumb={n}>
      <span className="note-pdf-thumb-img" style={{ width: W, height: Math.round(W * ratio) }} />
      <span className="note-pdf-thumb-n tabular-nums">{n}</span>
    </button>
  );
}

const PANEL_KEY = "etude.notes.pdfPanel";

/**
 * A whole PDF as a note of its own: the pages fill the screen, scrolled like a reader. The page count and zoom
 * go into `controls` (the note's top bar) with ☰, which opens a panel on the left: the PDF's chapters and
 * sections when it has them, or its pages as pictures. Ctrl/⌘ + and − zoom, Ctrl/⌘ 0 fits the width.
 */
export function PdfDocument({ url, name, className, controls, stateKey }: { url: string | null; name: string; className?: string; controls?: HTMLElement | null; stateKey?: string }) {
  const { t, fmtPercent } = useI18n();
  const pane = useContext(PaneIdCtx);
  const savedInit = stateKey ? tabScroll.getPdf(pane, stateKey) : undefined;
  const scroller = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<{ doc: PDFDocumentProxy; pdfjs: Pdfjs; base: number; ratio: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [zoom, setZoom] = useState(() => savedInit?.zoom ?? 1);
  const [at, setAt] = useState(() => savedInit?.at ?? 1);
  const [toc, setToc] = useState<Section[]>([]);
  const [panel, setPanel] = useState(() => localStorage.getItem(PANEL_KEY) === "1");
  const [view, setView] = useState<"toc" | "pages">("toc");
  const [shut, setShut] = useState<Set<string>>(new Set());
  const side = useRef<HTMLDivElement>(null);
  const restoringPdf = useRef(false);
  const restoredKeyRef = useRef<string | null>(null);
  useEffect(() => localStorage.setItem(PANEL_KEY, panel ? "1" : "0"), [panel]);
  const onPageScroll = usePageOnScroll(setAt);
  const { visualWidth: width, rasterWidth } = useSettledPdfWidth(scroller, 900);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!pdf || !el || !stateKey) return;
    if (restoredKeyRef.current === stateKey) return;
    restoredKeyRef.current = stateKey;
    const saved = tabScroll.getPdf(pane, stateKey);
    if (!saved || (saved.top <= 0 && saved.left <= 0)) return;
    restoringPdf.current = true;
    const restore = startElementScrollRestore(el, { top: saved.top, left: saved.left }, () => {
      restoringPdf.current = false;
    });
    return () => {
      restore.cancel();
      restoringPdf.current = false;
    };
  }, [pdf, pane, stateKey]);
  useEffect(() => {
    if (!stateKey || !pdf) return;
    const el = scroller.current;
    if (!el || restoringPdf.current) return;
    tabScroll.savePdf(pane, stateKey, { top: el.scrollTop, left: el.scrollLeft, zoom, at });
  }, [pane, stateKey, pdf, zoom, at]);
  useEffect(() => {
    if (!url) return;
    let live = true;
    let task: PDFDocumentLoadingTask | null = null;
    let doc: PDFDocumentProxy | null = null;
    setErr(null);
    setPdf(null);
    setToc([]);
    void loadPdfjs()
      .then(async (pdfjs) => {
        if (!live) return;
        task = openPdf(pdfjs, url);
        const d = await task.promise;
        if (!live) {
          destroyPdf(d, task);
          return;
        }
        doc = d;
        const p1 = await d.getPage(1);
        if (!live) return;
        const vp = p1.getViewport({ scale: 1 });
        setPdf({ doc: d, pdfjs, base: vp.width, ratio: vp.height / vp.width });
        const t = await outlineOf(d);
        if (live) (setToc(t), setView(t.length ? "toc" : "pages"));
      })
      .catch((e) => live && setErr(String(e?.message ?? e)));
    return () => {
      live = false;
      destroyPdf(doc, task);
    };
  }, [url]);
  const zoomBy = (d: number) => setZoom((z) => Math.min(3, Math.max(0.5, +(z + d).toFixed(2))));
  // In a Notebook pane the pane's zoom keys come here (only for the focused pane); on its own, the window's.
  // A pinch shows the pages scaled while the fingers move (as they are, a little soft) and draws them sharp at
  // the new size when they lift.
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  // The spot under the pointer stays put: it's held as a page and a place on it, since the pages are drawn anew.
  const pin = useRef<{ n: number; fx: number; fy: number; x: number; y: number } | null>(null);
  const pinAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-page]");
    if (!el || !scroller.current?.contains(el)) return null;
    const b = el.getBoundingClientRect();
    return { n: Number(el.dataset.page), fx: (x - b.left) / b.width, fy: (y - b.top) / b.height, x, y };
  };
  const keepPin = () => {
    const p = pin.current, s = scroller.current;
    const el = p && s?.querySelector<HTMLElement>(`[data-page="${p.n}"]`);
    if (!p || !s || !el) return;
    const b = el.getBoundingClientRect();
    const z = cssZoom(s) || 1;
    s.scrollTop += (b.top + p.fy * b.height - p.y) / z;
    s.scrollLeft += (b.left + p.fx * b.width - p.x) / z;
  };
  const inPane = useOwnZoom((by) => {
    if (typeof by !== "object") return by === 0 ? setZoom(1) : zoomBy(by * 0.25);
    const to = Math.min(3, Math.max(0.5, zoomRef.current * by.scale));
    const live = to / zoomRef.current;
    pin.current = pinAt(by.x, by.y) ?? pin.current;
    for (const k of scroller.current?.querySelectorAll<HTMLElement>("[data-page]") ?? []) k.style.zoom = by.end ? "" : String(live);
    if (by.end) {
      const z = +to.toFixed(2);
      if (z === zoomRef.current) keepPin(), (pin.current = null);
      else setZoom(z);
    } else keepPin();
  });
  useEffect(() => {
    if (inPane) return;
    const h = (e: KeyboardEvent) => {
      const by = zoomKey(e);
      if (by === null) return;
      if (by === 0) setZoom(1);
      else zoomBy(by * 0.25);
      e.preventDefault();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [inPane]);
  const goTo = (n: number) => {
    const el = scroller.current?.querySelector<HTMLElement>(`[data-page="${n}"]`);
    if (el && scroller.current) scroller.current.scrollTo({ top: el.offsetTop - 12, behavior: "smooth" });
    if (window.innerWidth < 768) setPanel(false);
  };
  // The page you're on stays in view in the panel.
  useEffect(() => {
    if (!panel || view !== "pages") return;
    side.current?.querySelector<HTMLElement>(`[data-thumb="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at, panel, view]);
  const fit = pdf ? Math.min(width - 48, 920) / pdf.base : 1;
  const scale = pdf ? Math.max(0.3, fit * zoom) : 1;
  const rasterFit = pdf ? Math.min(rasterWidth - 48, 920) / pdf.base : 1;
  const rasterScale = pdf ? Math.max(0.3, rasterFit * zoom) : 1;
  // After a pinch, the pages drawn at their new size: the spot that was under the fingers goes back under them.
  useLayoutEffect(() => {
    if (!pin.current) return;
    keepPin();
    const f = requestAnimationFrame(() => (keepPin(), (pin.current = null)));
    return () => cancelAnimationFrame(f);
  }, [scale]);
  const pages = pdf ? Array.from({ length: pdf.doc.numPages }, (_, i) => i + 1) : [];
  const rows = flat(toc);
  // The section you're reading: the last one that starts at or before this page.
  let here = -1;
  rows.forEach((r, i) => r.page != null && r.page <= at && (here = i));
  const hidden = (i: number) => {
    // A row is hidden when one of its parents is folded.
    for (let k = i - 1, d = rows[i].depth; k >= 0 && d > 0; k--) if (rows[k].depth < d) {
      if (shut.has(String(k))) return true;
      d = rows[k].depth;
    }
    return false;
  };
  const bar = pdf && (
    <span className="note-pdf-ctl">
      <button type="button" className={cn("note-cards-btn", panel && "is-on")} onClick={() => setPanel((x) => !x)} title={toc.length ? t("notes.editor.pdf.contentsAndPages") : t("notes.editor.pdf.pages")} aria-label={t("notes.editor.pdf.contentsAndPages")} aria-pressed={panel}><Menu className="size-4" /></button>
      <span className="note-pdf-ctl-n tabular-nums">{at} / {pdf.doc.numPages}</span>
      <span className="note-pdf-pill-sep" />
      <button type="button" className="note-cards-btn" onClick={() => zoomBy(-0.25)} title={t("notes.editor.pdf.zoomOutTitle", { shortcut: "Ctrl −" })} aria-label={t("notes.editor.pdf.zoomOut")}><Minus className="size-3.5" /></button>
      <button type="button" className="note-cards-btn min-w-[3.2rem] tabular-nums" onClick={() => setZoom(1)} title={t("notes.editor.pdf.fitWidthTitle", { shortcut: "Ctrl 0" })}>{fmtPercent(zoom, { maximumFractionDigits: 0 })}</button>
      <button type="button" className="note-cards-btn" onClick={() => zoomBy(0.25)} title={t("notes.editor.pdf.zoomInTitle", { shortcut: "Ctrl +" })} aria-label={t("notes.editor.pdf.zoomIn")}><Plus className="size-3.5" /></button>
    </span>
  );
  return (
    <div
      className={cn("note-pdf-doc", panel && pdf && "has-panel", className)}
      onClick={(e) => {
        // On a phone the panel floats over the pages: a tap on the dimmed pages closes it.
        if (panel && window.innerWidth < 768 && e.target === e.currentTarget) setPanel(false);
      }}
    >
      {pdf && (
        <aside ref={side} className="note-pdf-side" aria-label={t("notes.editor.pdf.contents")} aria-hidden={!panel} inert={!panel ? true : undefined}>
          {toc.length > 0 && (
            <div className="note-pdf-side-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={view === "toc"} className={cn(view === "toc" && "is-on")} onClick={() => setView("toc")}>{t("notes.editor.pdf.contents")}</button>
              <button type="button" role="tab" aria-selected={view === "pages"} className={cn(view === "pages" && "is-on")} onClick={() => setView("pages")}>{t("notes.editor.pdf.pages")}</button>
            </div>
          )}
          {view === "toc" && toc.length ? (
            <div className="note-pdf-toc" role="tree">
              {rows.map((r, i) =>
                hidden(i) ? null : (
                  <div key={i} className={cn("note-pdf-toc-row", i === here && "is-on")} style={{ paddingLeft: 6 + r.depth * 14 }} role="treeitem" aria-current={i === here ? "location" : undefined}>
                    {r.items.length ? (
                      <button type="button" className="note-pdf-toc-fold" aria-label={shut.has(String(i)) ? t("notes.editor.pdf.unfoldAria") : t("notes.editor.pdf.foldAria")} onClick={() => setShut((s) => { const x = new Set(s); x.has(String(i)) ? x.delete(String(i)) : x.add(String(i)); return x; })}>
                        <ChevronRight className={cn("size-3 transition-transform", !shut.has(String(i)) && "rotate-90")} />
                      </button>
                    ) : <span className="note-pdf-toc-fold" />}
                    <button type="button" className="note-pdf-toc-t" disabled={r.page == null} onClick={() => r.page != null && goTo(r.page)} title={r.title}>
                      <span className="truncate">{r.title}</span>
                      {r.page != null && <span className="note-pdf-toc-p tabular-nums">{r.page}</span>}
                    </button>
                  </div>
                ),
              )}
            </div>
          ) : (
            <div className="note-pdf-thumbs">
              {pages.map((n) => <PdfThumb key={n} doc={pdf.doc} n={n} base={pdf.base} ratio={pdf.ratio} on={n === at} onPick={goTo} />)}
            </div>
          )}
        </aside>
      )}
      <div
        ref={scroller}
        className="note-pdf note-pdf-full"
        tabIndex={0}
        aria-label={name}
        onScroll={(e) => {
          const el = e.currentTarget;
          onPageScroll(el);
          // The place is kept right away: closing the tab wouldn't wait for the next frame.
          if (stateKey && !restoringPdf.current && pdf) {
            tabScroll.savePdf(pane, stateKey, { top: el.scrollTop, left: el.scrollLeft, zoom, at });
          }
        }}
      >
        {err ? (
          <div className="px-6 py-5 text-[14px] text-[var(--danger)]">{t("notes.editor.pdf.openError", { error: err })}</div>
        ) : pdf ? (
          pages.map((n) => <PdfSheet key={n} doc={pdf.doc} n={n} scale={scale} rasterScale={rasterScale} pdfjs={pdf.pdfjs} ratio={pdf.ratio} base={pdf.base} />)
        ) : (
          <div className="px-6 py-5 text-[14px] text-muted-foreground">{t("notes.editor.pdf.opening")}</div>
        )}
      </div>
      {bar && (controls ? createPortal(bar, controls) : <div className="note-pdf-pill">{bar}</div>)}
    </div>
  );
}

/** Puts a PDF in the media for a PDF note; null when it isn't one or the upload fails (a toast says why). */
export async function uploadPdf(f: File) {
  return upload(f, "document");
}

// ------------------------------------------------------------------ nodes

const atom = { group: "block", atom: true, draggable: true, selectable: true } as const;

export const HtmlBlock = Node.create({
  name: "htmlEmbed",
  ...atom,
  addAttributes() {
    return { html: { default: "", parseHTML: (el: HTMLElement) => el.dataset.html ?? "" }, ...RESIZE_ATTRS };
  },
  parseHTML: () => [{ tag: "div[data-etude-html]" }],
  renderHTML: ({ node, HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-etude-html": "", "data-html": node.attrs.html ?? "" })],
  addNodeView() {
    return ReactNodeViewRenderer(HtmlView);
  },
  addCommands() {
    return { insertHtmlBlock: () => ({ commands }) => commands.insertContent({ type: this.name }) };
  },
});

export const VideoBlock = Node.create({
  name: "noteVideo",
  ...atom,
  addAttributes() {
    return {
      src: { default: null, parseHTML: (el: HTMLElement) => el.dataset.src || null },
      // A WebM recording can contain only audio. Leave normal video embeds alone.
      audio: { default: null, parseHTML: (el: HTMLElement) => el.hasAttribute("data-audio") || null,
        renderHTML: (attrs) => attrs.audio === true ? { "data-audio": "" } : {} },
      width: RESIZE_ATTRS.width,
    };
  },
  parseHTML: () => [{ tag: "div[data-etude-video]" }],
  renderHTML: ({ node, HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-etude-video": "", "data-src": node.attrs.src ?? "" })],
  addNodeView() {
    return ReactNodeViewRenderer(VideoView);
  },
  addCommands() {
    return { insertVideo: (attrs = {}) => ({ commands }) => commands.insertContent({ type: this.name, attrs }) };
  },
});

export const PdfBlock = Node.create({
  name: "notePdf",
  ...atom,
  addAttributes() {
    return { src: { default: null, parseHTML: (el: HTMLElement) => el.dataset.src || null }, name: { default: null, parseHTML: (el: HTMLElement) => el.dataset.name || null }, ...RESIZE_ATTRS };
  },
  parseHTML: () => [{ tag: "div[data-etude-pdf]" }],
  renderHTML: ({ node, HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-etude-pdf": "", "data-src": node.attrs.src ?? "", "data-name": node.attrs.name ?? "" })],
  addNodeView() {
    return ReactNodeViewRenderer(PdfView);
  },
  addCommands() {
    return { insertPdf: (attrs = {}) => ({ commands }) => commands.insertContent({ type: this.name, attrs }) };
  },
});

export const NoteEmbeds = [HtmlBlock, VideoBlock, PdfBlock];
