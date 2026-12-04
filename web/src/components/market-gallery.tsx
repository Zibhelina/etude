import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Maximize2, Pause, Play, X } from "lucide-react";
import { api, type MarketEntry } from "@/lib/api";
import { EtudeImg, useEtudeSrc } from "@/lib/local-url";
import { cn } from "@/lib/utils";
import { HArrows, useHScroll } from "@/lib/hscroll";
import { isPhone } from "@/lib/device";
import { useI18n } from "@/lib/i18n";
import "./market-gallery.css";

const isVideo = (p: string) => /\.(mp4|webm)$/.test(p);
/** Screens made for phones end in `-phone` (`03-wrong-answer-phone.webp`); the rest are desktop screens. Each device
 *  shows its own, and falls back to the other set when an entry only has one. Clips show on both. */
const forPhone = (p: string) => /-phone\.[a-z0-9]+$/.test(p);
function mediaForDevice(media: string[]): number[] {
  const all = media.map((_, i) => i);
  const phone = isPhone();
  const mine = all.filter((i) => isVideo(media[i]) || forPhone(media[i]) === phone);
  return mine.some((i) => !isVideo(media[i])) ? mine : all;
}

type Slide = { kind: "cover" } | { kind: "image"; src: string } | { kind: "video"; src: string };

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

/** The same gallery from catalog paths and a URL for each (Coming soon decks). */
export function MediaGallery({ name, media, url, cover }: { name: string; media: string[]; url(i: number): string; cover: React.ReactNode }) {
  const slides: Slide[] = [{ kind: "cover" }, ...mediaForDevice(media).map((i): Slide => (isVideo(media[i]) ? { kind: "video", src: url(i) } : { kind: "image", src: url(i) }))];
  return <Gallery name={name} slides={slides} cover={cover} />;
}

/** The same gallery for anything with just a cover (paid decks). */
export function CoverGallery({ cover }: { cover: React.ReactNode }) {
  return <Gallery name="" slides={[{ kind: "cover" }]} cover={cover} thumb={cover} />;
}

/**
 * App Store style: every preview side by side in one row that scrolls sideways (swipe, trackpad, the arrows, or
 * ← → with the row focused), snapping to each card. One preview fills the row; two or more show the next one peeking.
 */
function Gallery({ name, slides, cover }: { name: string; slides: Slide[]; cover: React.ReactNode; thumb?: React.ReactNode }) {
  const { t, fmtNumber } = useI18n();
  const row = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<number | null>(null);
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
        {slides.map((s, j) => (
          <div key={j} className="mk-gal-card" data-slide={s.kind}>
            {s.kind === "cover" ? (
              <div className="mk-gal-cover">{cover}</div>
            ) : s.kind === "video" ? (
              <Clip src={s.src} label={t("market.gallery.previewVideo", { name })} />
            ) : (
              <button type="button" className="mk-gal-shot" onClick={() => setZoom(j)} aria-label={t("market.gallery.openScreenshot")}>
                <EtudeImg src={s.src} alt={t("market.gallery.screenshotAlt", { name, n: fmtNumber(j) })} loading={j > 2 ? "lazy" : undefined} />
                <span className="mk-gal-zoom" aria-hidden="true"><Maximize2 className="size-3.5" /></span>
              </button>
            )}
          </div>
        ))}
      </div>
      <HArrows edge={hs.edge} page={hs.page} label={t("market.gallery.arrowLabel")} className="inset" />
      {zoom !== null && <Lightbox srcs={shots.map((j) => (slides[j] as { src: string }).src)} start={shots.indexOf(zoom)} name={name} onClose={() => setZoom(null)} onMove={() => {}} />}
    </section>
  );
}

/** Full-size screenshot viewer: ← → to move, Esc or a click outside to close. */
function Lightbox({ srcs, start, name, onClose, onMove }: { srcs: string[]; start: number; name: string; onClose(): void; onMove(i: number): void }) {
  const { t, fmtNumber } = useI18n();
  const [i, setI] = useState(Math.max(0, start));
  useEffect(() => onMove(i), [i]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
      else if (e.key === "ArrowRight") setI((x) => Math.min(srcs.length - 1, x + 1));
      else if (e.key === "ArrowLeft") setI((x) => Math.max(0, x - 1));
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [srcs.length, onClose]);
  return createPortal(
    <div className="market-lightbox" role="dialog" aria-modal="true" aria-label={t("market.gallery.lightboxLabel", { name, current: fmtNumber(i + 1), total: fmtNumber(srcs.length) })} onClick={onClose}>
      <EtudeImg src={srcs[i]} alt={t("market.gallery.screenshotAlt", { name, n: fmtNumber(i + 1) })} onClick={(e) => e.stopPropagation()} />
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
