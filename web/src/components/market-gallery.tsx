import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Pause, Play, X } from "lucide-react";
import { api, type MarketEntry } from "@/lib/api";
import { EtudeImg, useEtudeSrc } from "@/lib/local-url";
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

type Slide = { kind: "node"; node: React.ReactNode } | { kind: "image"; src: string; tall: boolean } | { kind: "video"; src: string } | { kind: "placeholder" };

const mediaSlides = (media: string[], url: (i: number) => string): Slide[] =>
  mediaForDevice(media).map((i) => (isVideo(media[i]) ? { kind: "video", src: url(i) } : { kind: "image", src: url(i), tall: forPhone(media[i]) }));

/**
 * The detail page's previews: the entry's screenshots and clips as matte cards. `lead` cards come first (a theme's
 * drawings). An entry with nothing to show falls back to its cover, which otherwise is already behind the page.
 */
export function MarketGallery({ entry, cover, lead = [] }: { entry: MarketEntry; cover: React.ReactNode; lead?: React.ReactNode[] }) {
  const media = (entry as MarketEntry & { media?: string[] }).media ?? [];
  const url = (i: number) => {
    const u = new URL(api.marketCoverUrl(entry.kind, entry.id), location.origin);
    u.pathname = u.pathname.replace("/cover/", "/media/") + `/${i}`;
    return u.pathname + u.search;
  };
  const slides: Slide[] = [...lead.map((node): Slide => ({ kind: "node", node })), ...mediaSlides(media, url)];
  return <Gallery name={entry.name} slides={slides.length ? slides : [{ kind: "node", node: cover }]} />;
}

/** The same gallery from catalog paths and a URL for each (Coming soon & Paid decks). */
export function MediaGallery({ name, media, url, cover }: { name: string; media: string[]; url(i: number): string; cover: React.ReactNode }) {
  const slides = mediaSlides(media, url);
  return <Gallery name={name} slides={slides.length ? slides : [{ kind: "node", node: cover }]} />;
}

/** Three cards' worth of space while a paid deck's previews load. */
export function GalleryLoading() {
  return <Gallery name="" slides={[{ kind: "placeholder" }, { kind: "placeholder" }, { kind: "placeholder" }]} />;
}

/** One preview card. The whole card opens the viewer; its 16:10 space is held until the picture is decoded. */
function Shot({ slide, alt, eager, onOpen }: { slide: Slide; alt: string; eager: boolean; onOpen(): void }) {
  const { t } = useI18n();
  const src = slide.kind === "image" ? slide.src : null;
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const el = imgRef.current;
    setLoaded(!!el && el.complete && el.naturalWidth > 0);
  }, [src]);
  return (
    <div className="mk-shot" data-slide={slide.kind} data-loaded={loaded ? "true" : undefined}>
      <div className="mk-shot-stage" data-hs-anchor>
        {(slide.kind === "placeholder" || (src && !loaded)) && <div className="et-shimmer" aria-hidden="true" />}
        {src && (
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
        )}
        {slide.kind === "node" && slide.node}
        {slide.kind === "video" && <Clip src={slide.src} label={alt} />}
      </div>
      {slide.kind !== "placeholder" && <button type="button" className="mk-shot-open" onClick={onOpen} aria-label={`${t("market.gallery.openScreenshot")}: ${alt}`} />}
    </div>
  );
}

/**
 * Every preview side by side in one row that scrolls sideways (swipe, trackpad, the arrows, or ← → with the row
 * focused), three to a view.
 */
function Gallery({ name, slides }: { name: string; slides: Slide[] }) {
  const { t, fmtNumber } = useI18n();
  const row = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const lbPresence = usePresence(zoom !== null, EXIT_MS.modal);
  const shownZoom = useRetainedValue(zoom, lbPresence.mounted);
  const hs = useHScroll(row, { dep: slides.length });
  const alt = (s: Slide, j: number) => (s.kind === "video" ? t("market.gallery.previewVideo", { name }) : t("market.gallery.screenshotAlt", { name, n: fmtNumber(j + 1) }));
  const tall = slides.some((s) => s.kind === "image" && s.tall);
  return (
    <div className="mk-gal" data-count={slides.length} data-tall={tall || undefined} role="group" aria-label={name ? t("market.gallery.previewsNamed", { name }) : t("market.gallery.previews")}>
      <div className="mk-gal-row" ref={row} {...hs.rowProps} data-gallery-row>
        {slides.map((s, j) => <Shot key={"src" in s ? s.src : j} slide={s} alt={alt(s, j)} eager={j < 3} onOpen={() => setZoom(j)} />)}
      </div>
      <HArrows edge={hs.edge} page={hs.page} label={t("market.gallery.arrowLabel")} className="inset" />
      {lbPresence.mounted && shownZoom != null && (
        <Lightbox slides={slides} start={shownZoom} name={name} alt={alt} open={zoom !== null} presence={lbPresence} onClose={() => setZoom(null)} />
      )}
    </div>
  );
}

/** Full-size viewer: ← → to move, Esc or a click outside to close. */
function Lightbox({ slides, start, name, alt, open, presence, onClose }: { slides: Slide[]; start: number; name: string; alt(s: Slide, i: number): string; open: boolean; presence: PresenceResult; onClose(): void }) {
  const { t, fmtNumber } = useI18n();
  const [i, setI] = useState(start);
  useEffect(() => {
    if (open) setI(start);
  }, [open, start]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
      else if (e.key === "ArrowRight") setI((x) => Math.min(slides.length - 1, x + 1));
      else if (e.key === "ArrowLeft") setI((x) => Math.max(0, x - 1));
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [open, slides.length, onClose]);
  const s = slides[i];
  const media = { className: "market-lightbox-media", onClick: (e: React.MouseEvent) => e.stopPropagation(), onAnimationEnd: presence.onAnimationEnd };
  return createPortal(
    <div
      className="market-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={t("market.gallery.lightboxLabel", { name, current: fmtNumber(i + 1), total: fmtNumber(slides.length) })}
      data-state={presence.state}
      data-closing={presence.closing ? "" : undefined}
      aria-hidden={presence.closing || undefined}
      inert={presence.closing || undefined}
      onClick={onClose}
    >
      {s?.kind === "image" && <EtudeImg src={s.src} alt={alt(s, i)} {...media} />}
      {s?.kind === "video" && <BigClip key={s.src} src={s.src} label={alt(s, i)} {...media} />}
      {s?.kind === "node" && <div {...media} className="market-lightbox-media market-lightbox-node">{s.node}</div>}
      <button type="button" className="market-lightbox-close" aria-label={t("market.action.close")} onClick={(e) => { e.stopPropagation(); onClose(); }}><X className="size-5" /></button>
      {slides.length > 1 && (
        <>
          <button type="button" className="market-lightbox-arrow left" disabled={i === 0} aria-label={t("market.gallery.prevScreenshot")} onClick={(e) => { e.stopPropagation(); setI(i - 1); }}><ChevronLeft className="size-6" /></button>
          <button type="button" className="market-lightbox-arrow right" disabled={i === slides.length - 1} aria-label={t("market.gallery.nextScreenshot")} onClick={(e) => { e.stopPropagation(); setI(i + 1); }}><ChevronRight className="size-6" /></button>
          <div className="market-lightbox-count">{fmtNumber(i + 1)} / {fmtNumber(slides.length)}</div>
        </>
      )}
    </div>,
    document.body,
  );
}

function BigClip({ src, label, ...rest }: { src: string; label: string } & React.ComponentProps<"video">) {
  return <video {...rest} src={useEtudeSrc(src)} muted loop playsInline controls autoPlay aria-label={label} />;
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
    <>
      <video ref={ref} src={useEtudeSrc(src)} muted loop playsInline preload="auto" aria-label={label} onPlay={() => setPaused(false)} onPause={() => setPaused(true)} />
      <button type="button" className="market-clip-toggle" data-paused={paused || undefined} aria-label={paused ? t("market.gallery.playPreview") : t("market.gallery.pausePreview")} onClick={toggle}>
        {paused ? <Play className="size-3.5 fill-current" /> : <Pause className="size-3.5 fill-current" />}
      </button>
    </>
  );
}
