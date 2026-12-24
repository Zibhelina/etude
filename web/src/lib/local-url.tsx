// Images, video and downloads that point at the app's own URLs (/media/…, /api/market/cover/…,
// /api/export) load from the Etude server on the desktop. With no server (the web edition and the
// phone apps, see transport.ts) the browser can't fetch them, so they're answered by the core worker
// and handed to the page as blob: URLs.
import { useEffect, useState, useSyncExternalStore, type ComponentProps } from "react";
import { toast } from "sonner";
import { ArrowDownToLine } from "lucide-react";
import { etudeFetch, isLocal, withApiToken } from "@/lib/transport";
import { BASE } from "@/lib/router";
import { isNativeApp } from "@/lib/platform";
import { MEDIA_EVENT, MEDIA_STATE_EVENT, mediaPending } from "@/lib/sync";
import { cn } from "@/lib/utils";
import { t, useI18n } from "@/lib/i18n";

const OWN = /^\/(api|media|type-assets)\//;

function stripBase(pathname: string, base = BASE): string {
  const prefix = base.replace(/\/+$/, "");
  if (!prefix) return pathname;
  if (pathname === prefix) return "/";
  return pathname.startsWith(prefix + "/") ? pathname.slice(prefix.length) : pathname;
}

/** The path of one of the app's own resources ("/media/x.png"), or null for anything else. */
export function ownPath(url: string | null | undefined, base = BASE): string | null {
  if (!url) return null;
  try {
    if (url.startsWith("/") && !url.startsWith("//")) {
      const u = new URL(url, "http://etude.local");
      const pathname = stripBase(u.pathname, base);
      return OWN.test(pathname) ? pathname + u.search : null;
    }
    const u = new URL(url, location.href);
    const customScheme = u.protocol === "capacitor:" || u.protocol === "ionic:" || u.origin === "null" || location.origin === "null";
    const sameOrigin = customScheme
      ? (location.origin !== "null" && `${u.protocol}//${u.host}` === location.origin) ||
        (u.protocol === location.protocol && u.host === location.host)
      : u.origin === location.origin;
    const pathname = stripBase(u.pathname, base);
    return sameOrigin && OWN.test(pathname) ? pathname + u.search : null;
  } catch {
    return null;
  }
}

const MAX_BLOBS = 150;
interface BlobEntry {
  promise: Promise<string>;
  url: string | null;
  refs: number;
}
const blobs = new Map<string, BlobEntry>();

function touchBlob(path: string, entry: BlobEntry) {
  blobs.delete(path);
  blobs.set(path, entry);
}

function evictBlobs() {
  if (blobs.size <= MAX_BLOBS) return;
  for (const [k, entry] of blobs) {
    if (blobs.size <= MAX_BLOBS) break;
    // Skip active or still-loading entries so live <img>/<video> elements aren't revoked mid-display.
    if (entry.refs > 0 || entry.url === null) continue;
    blobs.delete(k);
    URL.revokeObjectURL(entry.url);
  }
}

/** A blob: URL with the resource's bytes, fetched from the core once per path. */
export function localBlobUrl(path: string): Promise<string> {
  const existing = blobs.get(path);
  if (existing) {
    touchBlob(path, existing);
    return existing.promise;
  }
  const entry: BlobEntry = { promise: null!, url: null, refs: 0 };
  entry.promise = etudeFetch(path).then(async (r) => {
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    const u = URL.createObjectURL(await r.blob());
    entry.url = u;
    evictBlobs();
    return u;
  });
  entry.promise.catch(() => {
    if (blobs.get(path) === entry) blobs.delete(path);
  });
  blobs.set(path, entry);
  evictBlobs();
  return entry.promise;
}

export function acquireBlobUrl(path: string): { promise: Promise<string>; release: () => void } {
  const promise = localBlobUrl(path);
  const entry = blobs.get(path);
  if (entry) entry.refs++;
  let released = false;
  return {
    promise,
    release: () => {
      if (released) return;
      released = true;
      if (entry) {
        entry.refs = Math.max(0, entry.refs - 1);
        if (entry.refs === 0) evictBlobs();
      }
    },
  };
}

const noopSubscribe = () => () => {};

let mediaArrivalCount = 0;
const mediaArrivalSubs = new Set<() => void>();
let mediaArrivalListening = false;
function onMediaArrival() {
  mediaArrivalCount++;
  for (const fn of mediaArrivalSubs) fn();
}
function subscribeMediaArrivals(fn: () => void) {
  mediaArrivalSubs.add(fn);
  if (!mediaArrivalListening) {
    mediaArrivalListening = true;
    window.addEventListener(MEDIA_EVENT, onMediaArrival);
  }
  return () => {
    mediaArrivalSubs.delete(fn);
    if (mediaArrivalSubs.size === 0 && mediaArrivalListening) {
      mediaArrivalListening = false;
      window.removeEventListener(MEDIA_EVENT, onMediaArrival);
    }
  };
}
const getMediaArrivalCount = () => mediaArrivalCount;

const mediaPendingSubs = new Set<() => void>();
let mediaPendingListening = false;
function onMediaState() {
  for (const fn of mediaPendingSubs) fn();
}
function subscribeMediaPending(fn: () => void) {
  mediaPendingSubs.add(fn);
  if (!mediaPendingListening) {
    mediaPendingListening = true;
    window.addEventListener(MEDIA_STATE_EVENT, onMediaState);
  }
  return () => {
    mediaPendingSubs.delete(fn);
    if (mediaPendingSubs.size === 0 && mediaPendingListening) {
      mediaPendingListening = false;
      window.removeEventListener(MEDIA_STATE_EVENT, onMediaState);
    }
  };
}

/** Counts media files arriving from another device (MEDIA_EVENT), so a missing image can ask again. */
export function useMediaArrivals(enabled = true): number {
  return useSyncExternalStore(enabled ? subscribeMediaArrivals : noopSubscribe, getMediaArrivalCount, getMediaArrivalCount);
}

/** Whether media files are still on their way from the sync. */
export function useMediaPending(enabled = true): boolean {
  return useSyncExternalStore(enabled ? subscribeMediaPending : noopSubscribe, mediaPending, () => false);
}

/** `src` for an <img>, <video> or <audio>: the URL itself with a server, a blob: URL without one (undefined while it loads). */
export function useEtudeSrc(url: string | null | undefined): string | undefined {
  return useEtudeMedia(url).src;
}

/** `useEtudeSrc`, and whether the core said the file isn't here (without a server). */
function useEtudeMedia(url: string | null | undefined): { src: string | undefined; missing: boolean } {
  const path = isLocal() ? ownPath(url) : null;
  const [src, setSrc] = useState<{ path: string; url: string } | null>(null);
  // A file that wasn't here may arrive with the media sync: then it's asked for again.
  const [missing, setMissing] = useState(false);
  const arrivals = useMediaArrivals(!!path && missing);
  useEffect(() => {
    if (!path) return;
    let live = true;
    const handle = acquireBlobUrl(path);
    handle.promise.then(
      (u) => live && (setSrc({ path, url: u }), setMissing(false)),
      () => live && (setSrc(null), setMissing(true)),
    );
    return () => {
      live = false;
      handle.release();
    };
  }, [path, missing ? arrivals : 0]);
  if (!path) return { src: url ? withApiToken(url) : undefined, missing: false };
  return { src: src?.path === path ? src.url : undefined, missing };
}

/** HTML from Markdown with the app's own image URLs parked in data-etude-src, so the browser doesn't request them; `loadLocalMedia` fills them in. */
export function parkLocalMedia(html: string): string {
  if (!isLocal()) return html;
  return html.replace(/(<(?:img|video|audio|source)\b[^>]*?\s)src=("|')([^"']*)\2/gi, (m, head: string, q: string, url: string) => (ownPath(url) ? `${head}data-etude-src=${q}${url}${q}` : m));
}

/** Gives every [data-etude-src] element under `root` its blob: URL and returns a cleanup that releases their refcounts. */
export function loadLocalMedia(root: HTMLElement): () => void {
  let live = true;
  const handles: { release: () => void }[] = [];
  root.querySelectorAll<HTMLElement>("[data-etude-src]").forEach((el) => {
    const path = ownPath(el.getAttribute("data-etude-src"));
    if (!path) return;
    const handle = acquireBlobUrl(path);
    handles.push(handle);
    handle.promise.then((u) => live && el.setAttribute("src", u), () => {});
  });
  return () => {
    live = false;
    for (const h of handles) h.release();
  };
}

/** Use the Android document picker, iOS share sheet or a browser download. */
export async function saveBlobFile(blob: Blob, filename: string): Promise<void> {
  const save = (globalThis as { __etudeSaveFile?: (blob: Blob, name: string) => Promise<void> }).__etudeSaveFile;
  if (save) return save(blob, filename);
  if (isNativeApp() && typeof navigator !== "undefined" && typeof navigator.share === "function" && typeof File !== "undefined") {
    const file = new File([blob], filename, { type: blob.type || "application/octet-stream" });
    let canShare = false;
    try {
      canShare = typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
    } catch {
      canShare = false;
    }
    if (canShare) {
      try {
        await navigator.share({ files: [file], title: filename });
        return;
      } catch (err) {
        if ((err as { name?: string } | null)?.name === "AbortError") return;
        throw err;
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const tmp = document.createElement("a");
  tmp.href = url;
  tmp.download = filename;
  document.body.appendChild(tmp);
  tmp.click();
  tmp.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * onClick for a download link to one of the app's own URLs (<a href="/api/export" download>).
 * Without a server it fetches the file from the core and saves it; with one the link works as is.
 */
export function etudeDownload(e: React.MouseEvent<HTMLAnchorElement>) {
  if (!isLocal()) return;
  const a = e.currentTarget;
  const path = ownPath(a.getAttribute("href"));
  if (!path) return;
  e.preventDefault();
  downloadLocalFile(path, a.getAttribute("download") || path.split("/").pop() || "download");
}

export function downloadLocalFile(path: string, filename: string) {
  void etudeFetch(path)
    .then(async (r) => {
      if (!r.ok) throw new Error(`${r.status}`);
      await saveBlobFile(await r.blob(), filename);
    })
    .catch((err) => toast.error(t("media.download.saveFailed", { error: err instanceof Error ? err.message : String(err) })));
}

/** <img> that also loads the app's own URLs when there's no server. */
export function EtudeImg({ src, onError, loading = "lazy", decoding = "async", ...rest }: ComponentProps<"img">) {
  // A collection image that isn't here yet says it's on its way while media files sync, and is drawn again when they arrive.
  const collection = /^\/media\//.test(ownPath(src) ?? "");
  const arrivals = useMediaArrivals(collection);
  const pending = useMediaPending(collection);
  const [failed, setFailed] = useState<{ src: string | undefined; at: number } | null>(null);
  const failedAt = failed && failed.src === src ? failed.at : null;
  useEffect(() => {
    setFailed(null);
  }, [src]);
  const media = useEtudeMedia(src);
  if (collection && pending && (media.missing || failedAt === arrivals)) return <ImageOnItsWay className={rest.className} width={rest.width} height={rest.height} />;
  return <img {...rest} loading={loading} decoding={decoding} key={failedAt === null ? "first" : arrivals} src={media.src} onError={(e) => (setFailed({ src, at: arrivals }), onError?.(e))} />;
}

function ImageOnItsWay({ className, width, height }: { className?: string; width?: number | string; height?: number | string }) {
  const { t } = useI18n();
  return (
    <span role="img" aria-label={t("sync.media.imageOnItsWayAria")} className={cn("inline-flex min-h-24 min-w-40 flex-col items-center justify-center gap-1 rounded-lg border border-dashed bg-muted/40 px-4 py-3 text-center text-xs text-muted-foreground", className, "bg-muted/40")} style={{ width, height }}>
      <ArrowDownToLine className="size-5" aria-hidden />
      <span className="font-medium text-foreground/80">{t("sync.media.imageOnItsWay")}</span>
      <span>{t("sync.media.stillSyncing")}</span>
    </span>
  );
}
