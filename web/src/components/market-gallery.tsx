import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Maximize2, Pause, Play, X } from "lucide-react";
import { api, type MarketEntry } from "@/lib/api";
import { EtudeImg, useEtudeSrc } from "@/lib/local-url";
import { cn } from "@/lib/utils";
import { EXIT_MS, usePresence, useRetainedValue, type PresenceResult } from "@/lib/motion-presence";
import { HArrows, useHScroll } from "@/lib/hscroll";
import { isPhone } from "@/lib/device";
import { useI18n } from "@/lib/i18n";
import "./market-gallery.css";

const isVideo = (p: string) => /\.(mp4|webm)$/.test(p);
/** Screens made for phones end in `-phone` (`03-wrong-answer-phone.webp`); the rest are desktop screens. Each device
 *  shows its own, and falls back to the other set when an entry only has one. Clips show on both. */
const forPhone = (p: string) => /-phone\.[a-z0-9]+$/.test(p);
export function mediaForDevice(media: string[]): number[] {
  const all = media.map((_, i) => i);
  const phone = isPhone();
  const mine = all.filter((i) => isVideo(media[i]) || forPhone(media[i]) === phone);
  return mine.some((i) => !isVideo(media[i])) ? mine : all;
}

/** Deduped browser image warmer so hovering or opening a Market card has showcase photos decoded before click. */
const prefetchedUrls = new Set<string>();
export function prefetchMediaUrls(urls: string[], limit = 3) {
  let warmed = 0;
  for (const src of urls) {
    if (warmed >= limit) break;
    if (!src || prefetchedUrls.has(src)) continue;
    prefetchedUrls.add(src);
    warmed++;
    const img = new Image();
    img.decoding = "async";
    img.src = src;
  }
}

export function prefetchFreeGallery(entry: MarketEntry, limit = 3) {
  const media = (entry as MarketEntry & { media?: string[] }).media ?? [];
  if (!media.length) return;
  const base = api.marketCoverUrl(entry.kind, entry.id);
  const urls = mediaForDevice(media)
    .filter((i) => !isVideo(media[i]))
    .slice(0, limit)
    .map((i) => {
      const u = new URL(base, location.origin);
      u.pathname = u.pathname.replace("/cover/", "/media/") + `/${i}`;
      return u.pathname + u.search;
    });
  prefetchMediaUrls(urls, limit);
}

type Slide = { kind: "cover" } | { kind: "image"; src: string } | { kind: "video"; src: string } | { kind: "placeholder" };

/**
 * The detail page's gallery: one large view with the cover first, then the entry's screenshots and clips,
 * and a row of thumbnails to pick from. Screenshots open full size; clips play muted while on screen.
 */
export function MarketGallery({ entry, cover }: { entry: MarketEntry; cover: React.ReactNode }) {
  const media = (entry as MarketEntry & { media?: string[] }).media ?? [];
  const url = (i: number) => {
    const u = new URL(api.marketCoverUrl(entry.kind, entry.id), location.origin);
    u.pathname = u.pathname.replace("/cover/", "/media/") + `/${i}`;
    return u.pathname + u.search;
  };
  const slides: Slide[] = [{ kind: "cover" }, ...mediaForDevice(media).map((i): Slide => (isVideo(media[i]) ? { kind: "video", src: url(i) } : { kind: "image", src: url(i) }))];
  return <Gallery name={entry.name} slides={slides} cover={cover} thumb={entry.kind === "theme" ? cover : entry.cover ? <EtudeImg src={api.marketCoverUrl(entry.kind, entry.id)} alt="" /> : cover} />;
}

/** The same gallery from catalog paths and a URL for each (Coming soon & Paid decks). */
export function MediaGallery({ name, media, url, cover }: { name: string; media: string[]; url(i: number): string; cover: React.ReactNode }) {
  const slides: Slide[] = [{ kind: "cover" }, ...mediaForDevice(media).map((i): Slide => (isVideo(media[i]) ? { kind: "video", src: url(i) } : { kind: "image", src: url(i) }))];
  return <Gallery name={name} slides={slides} cover={cover} />;
}

/** The same gallery for anything with just a cover (or while paid gallery slots are still loading). */
export function CoverGallery({ cover, loadingSlots = 0 }: { cover: React.ReactNode; loadingSlots?: number }) {
  const slides: Slide[] = [{ kind: "cover" }, ...Array.from({ length: loadingSlots }, (): Slide => ({ kind: "placeholder" }))];
  return <Gallery name="" slides={slides} cover={cover} thumb={cover} />;
}

/** One screenshot slide: holds full 16:10 shimmer space until decoded (no collapsed sliver) and fades in smoothly. */
function GalleryShot({ src, alt, eager, onOpen }: { src: string; alt: string; eager: boolean; onOpen(): void }) {
  const { t } = useI18n();
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) setLoaded(true);
    else setLoaded(false);
  }, [src]);
  return (
    <div className="mk-gal-card" data-slide="image" data-loaded={loaded ? "true" : undefined}>
      {!loaded && <div className="mk-gal-shimmer et-shimmer" aria-hidden="true" />}
      <button type="button" className="mk-gal-shot" onClick={onOpen} aria-label={t("market.gallery.openScreenshot")}>
        <EtudeImg
          ref={imgRef}
          src={src}
          alt={alt}
          loading={eager ? undefined : "lazy"}
          decoding="async"
          fetchPriority={eager ? "high" : undefined}
          onLoad={() => setLoaded(true)}
          onError={() => setLoaded(true)}
        />
        <span className="mk-gal-zoom" aria-hidden="true"><Maximize2 className="size-3.5" /></span>
      </button>
    </div>
  );
}

/**
 * App Store style: every preview side by side in one row that scrolls sideways (swipe, trackpad, the arrows, or
 * ← → with the row focused), snapping to each card. One preview fills the row; two or more show the next one peeking.
 */
function Gallery({ name, slides, cover }: { name: string; slides: Slide[]; cover: React.ReactNode; thumb?: React.ReactNode }) {
  const { t, fmtNumber } = useI18n();
  const row = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const lbPresence = usePresence(zoom !== null, EXIT_MS.modal);
  const shownZoom = useRetainedValue(zoom, lbPresence.mounted);
  const shots = slides.map((s, j) => (s.kind === "image" ? j : -1)).filter((j) => j >= 0);
  const hs = useHScroll(row, { dep: slides.length });
  return (
    <section className={cn("mk-gal", slides.length === 1 && "single")} aria-label={name ? t("market.gallery.previewsNamed", { name }) : t("market.gallery.previews")}>
      <div
        className="mk-gal-row"
        ref={row}
        {...hs.rowProps}
        data-gallery-row
      >
        {slides.map((s, j) =>
          s.kind === "image" ? (
            <GalleryShot key={s.src} src={s.src} alt={t("market.gallery.screenshotAlt", { name, n: fmtNumber(j) })} eager={j <= 3} onOpen={() => setZoom(j)} />
          ) : (
            <div key={j} className="mk-gal-card" data-slide={s.kind}>
              {s.kind === "cover" ? (
                <div className="mk-gal-cover">{cover}</div>
              ) : s.kind === "placeholder" ? (
                <div className="mk-gal-shimmer et-shimmer" aria-hidden="true" />
              ) : (
                <Clip src={s.src} label={t("market.gallery.previewVideo", { name })} />
              )}
            </div>
          ),
        )}
      </div>
      <HArrows edge={hs.edge} page={hs.page} label={t("market.gallery.arrowLabel")} className="inset" />
      {lbPresence.mounted && shownZoom != null && (
        <Lightbox
          srcs={shots.map((j) => (slides[j] as { src: string }).src)}
          start={shots.indexOf(shownZoom)}
          name={name}
          open={zoom !== null}
          presence={lbPresence}
          onClose={() => setZoom(null)}
          onMove={() => {}}
        />
      )}
    </section>
  );
}

/** Full-size screenshot viewer: ← → to move, Esc or a click outside to close. */
function Lightbox({ srcs, start, name, open, presence, onClose, onMove }: { srcs: string[]; start: number; name: string; open: boolean; presence: PresenceResult; onClose(): void; onMove(i: number): void }) {
  const { t, fmtNumber } = useI18n();
  const [i, setI] = useState(Math.max(0, start));
  useEffect(() => {
    if (open && start >= 0) setI(start);
  }, [open, start]);
  useEffect(() => onMove(i), [i]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
      else if (e.key === "ArrowRight") setI((x) => Math.min(srcs.length - 1, x + 1));
      else if (e.key === "ArrowLeft") setI((x) => Math.max(0, x - 1));
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [open, srcs.length, onClose]);
  return createPortal(
    <div
      className="market-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={t("market.gallery.lightboxLabel", { name, current: fmtNumber(i + 1), total: fmtNumber(srcs.length) })}
      data-state={presence.state}
      data-closing={presence.closing ? "" : undefined}
      aria-hidden={presence.closing || undefined}
      inert={presence.closing || undefined}
      onClick={onClose}
    >
      <EtudeImg src={srcs[i]} alt={t("market.gallery.screenshotAlt", { name, n: fmtNumber(i + 1) })} onClick={(e) => e.stopPropagation()} onAnimationEnd={presence.onAnimationEnd} />
      <button type="button" className="market-lightbox-close" aria-label={t("market.action.close")} onClick={(e) => { e.stopPropagation(); onClose(); }}><X className="size-5" /></button>
      {srcs.length > 1 && (
        <>
          <button type="button" className="market-lightbox-arrow left" disabled={i === 0} aria-label={t("market.gallery.prevScreenshot")} onClick={(e) => { e.stopPropagation(); setI(i - 1); }}><ChevronLeft className="size-6" /></button>
          <button type="button" className="market-lightbox-arrow right" disabled={i === srcs.length - 1} aria-label={t("market.gallery.nextScreenshot")} onClick={(e) => { e.stopPropagation(); setI(i + 1); }}><ChevronRight className="size-6" /></button>
          <div className="market-lightbox-count">{fmtNumber(i + 1)} / {fmtNumber(srcs.length)}</div>
        </>
      )}
    </div>,
    document.body,
  );
}

/** A muted looping clip that plays only while it's mostly on screen, with one small play/pause button. */
function Clip({ src, label }: { src: string; label: string }) {
  const { t } = useI18n();
  const ref = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(true);
  const userPaused = useRef(false);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const io = new IntersectionObserver(([e]) => {
      if (e.intersectionRatio > 0.6 && !userPaused.current && !reduce) v.play().catch(() => {});
      else v.pause();
    }, { threshold: [0, 0.6, 1] });
    io.observe(v);
    return () => { io.disconnect(); v.pause(); };
  }, []);
  const toggle = () => {
    const v = ref.current;
    if (!v) return;
    userPaused.current = !v.paused;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };
  return (
    <figure className="mk-gal-clip">
      <video ref={ref} src={useEtudeSrc(src)} muted loop playsInline preload="auto" aria-label={label} onPlay={() => setPaused(false)} onPause={() => setPaused(true)} onClick={toggle} />
      <button type="button" className="market-clip-toggle" data-paused={paused || undefined} aria-label={paused ? t("market.gallery.playPreview") : t("market.gallery.pausePreview")} onClick={toggle}>
        {paused ? <Play className="size-3.5 fill-current" /> : <Pause className="size-3.5 fill-current" />}
      </button>
    </figure>
  );
}
