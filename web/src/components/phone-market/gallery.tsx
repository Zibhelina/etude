import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { EtudeImg, useEtudeSrc } from "@/lib/local-url";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

// ============================================================================
// CLEAN SWIPEABLE PREVIEW GALLERY + APP-STORE LIGHTBOX (Done + dots only)
// ============================================================================

export type PhonePreviewSlide =
  | { kind: "image"; src: string; own?: boolean }
  | { kind: "video"; src: string }
  | { kind: "node"; node: React.ReactNode };

function PhonePreviewClip({ src, label }: { src: string; label: string }) {
  const resolved = useEtudeSrc(src);
  return <video src={resolved} muted loop playsInline autoPlay aria-label={label} />;
}

/** App-Store full-screen swipeable lightbox: ONLY Done + bottom pagination dots (no Prev/Next/Zoom buttons). */
function PhoneShotLightbox({
  slides,
  initialIndex,
  name,
  onClose,
}: {
  slides: { src: string; own?: boolean }[];
  initialIndex: number;
  name: string;
  onClose(): void;
}) {
  const { t, fmtNumber } = useI18n();
  const railRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(Math.max(0, Math.min(slides.length - 1, initialIndex)));

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const targetLeft = active * rail.clientWidth;
    rail.scrollLeft = targetLeft;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        const rail = railRef.current;
        if (!rail || slides.length <= 1) return;
        e.preventDefault();
        const delta = e.key === "ArrowRight" ? 1 : -1;
        const next = Math.max(0, Math.min(slides.length - 1, active + delta));
        setActive(next);
        rail.scrollTo({ left: next * rail.clientWidth, behavior: "smooth" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, active, slides.length]);

  const handleScroll = () => {
    const rail = railRef.current;
    if (!rail || rail.clientWidth <= 0) return;
    const idx = Math.round(rail.scrollLeft / rail.clientWidth);
    const clamped = Math.max(0, Math.min(slides.length - 1, idx));
    if (clamped !== active) setActive(clamped);
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="pmk-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={t("market.gallery.lightboxLabel", { name, current: fmtNumber(active + 1), total: fmtNumber(slides.length) })}
      data-phone-lightbox
    >
      <div className="pmk-lb-bar">
        <button
          type="button"
          className="pmk-lb-done"
          onClick={() => {
            haptic("light");
            onClose();
          }}
        >
          {t("editor.common.done")}
        </button>
      </div>
      <div ref={railRef} className="pmk-lb-rail" onScroll={handleScroll}>
        {slides.map((slide, idx) => (
          <div key={`${slide.src}-${idx}`} className="pmk-lb-slide">
            <div className="pmk-lb-frame">
              {slide.own === false ? (
                <img src={slide.src} alt={t("market.gallery.screenshotAlt", { name, n: fmtNumber(idx + 1) })} />
              ) : (
                <EtudeImg src={slide.src} alt={t("market.gallery.screenshotAlt", { name, n: fmtNumber(idx + 1) })} />
              )}
            </div>
          </div>
        ))}
      </div>
      {slides.length > 1 && (
        <div className="pmk-lb-foot">
          <div className="pmk-lb-dots" aria-hidden="true">
            {slides.map((_, idx) => (
              <i key={idx} className={idx === active ? "is-on" : undefined} />
            ))}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

export function PhonePreviewGallery({ name, slides }: { name: string; slides: PhonePreviewSlide[] }) {
  const { t, fmtNumber } = useI18n();
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  const imageSlides = useMemo(
    () =>
      slides.flatMap((s, idx) =>
        s.kind === "image" ? [{ src: s.src, own: s.own, slideIndex: idx }] : [],
      ),
    [slides],
  );

  if (!slides.length) return null;

  return (
    <>
      <div className="pmk-shots" data-phone-preview-shots>
        {slides.map((s, idx) => {
          if (s.kind === "image") {
            const lbIndex = imageSlides.findIndex((item) => item.slideIndex === idx);
            return (
              <button
                key={`${s.src}-${idx}`}
                type="button"
                className={cn("pmk-shot-card", slides.length === 1 && "is-single")}
                aria-label={t("market.gallery.openScreenshot")}
                onClick={() => {
                  haptic("light");
                  if (lbIndex >= 0) setLightboxIdx(lbIndex);
                }}
              >
                {s.own === false ? (
                  <img
                    src={s.src}
                    alt={t("market.gallery.screenshotAlt", { name, n: fmtNumber(idx + 1) })}
                    loading={idx <= 2 ? undefined : "lazy"}
                  />
                ) : (
                  <EtudeImg
                    src={s.src}
                    alt={t("market.gallery.screenshotAlt", { name, n: fmtNumber(idx + 1) })}
                    loading={idx <= 2 ? undefined : "lazy"}
                  />
                )}
              </button>
            );
          }
          if (s.kind === "video") {
            return (
              <div key={`${s.src}-${idx}`} className={cn("pmk-shot-card is-node", slides.length === 1 && "is-single")}>
                <PhonePreviewClip src={s.src} label={t("market.gallery.previewVideo", { name })} />
              </div>
            );
          }
          return (
            <div key={`node-${idx}`} className={cn("pmk-shot-card is-node", slides.length === 1 && "is-single")}>
              {s.node}
            </div>
          );
        })}
      </div>

      {lightboxIdx !== null && imageSlides.length > 0 && (
        <PhoneShotLightbox
          slides={imageSlides}
          initialIndex={lightboxIdx}
          name={name}
          onClose={() => setLightboxIdx(null)}
        />
      )}
    </>
  );
}
