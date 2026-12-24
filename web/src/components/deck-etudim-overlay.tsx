// Art-directed Etudim mathematical & subject plates for full-size mobile deck covers
// (Home S1 carousel & Deck Detail H1/H2 heroes).
//
// Coordinates every painting with its vector diagram via:
//  1. Curated Editorial Art Profiles for bundled editorial-* paintings, AND
//  2. A fast, cached 48x64 offscreen-canvas analyzer (simulating exact object-fit: cover crop)
//     for arbitrary user-uploaded covers — locating the calmest negative-space expanse,
//     selecting light-vs-dark ink polarity, extracting a restrained studio palette directly from
//     the artwork, and protecting local mixed-horizon labels without crude black drop-shadows.
import { useEffect, useRef, type RefObject } from "react";
import { getEditorialArtProfile, supportsEtudimOverlay } from "@/lib/deck-skins";
import { prefersReducedMotion } from "@/lib/reduce-motion";
import { cn } from "@/lib/utils";
import type { CoverAnalysis, CoverScrimMetrics, EtudimOverlayVariant } from "./etudim/types";
export type { EtudimOverlayVariant, CoverScrimMetrics } from "./etudim/types";
import { pickEtudimScene } from "./etudim/scenes";
export { ETUDIM_SCENES, type EtudimScene, pickEtudimScene } from "./etudim/scenes";
import { clamp } from "./etudim/color";
import { IDENTITY_FRAMING, analysisFromProfile, analyzeCoverImage, detectTitleFocalAvoidance, fallbackAnalysis, scrimMetricsFrom } from "./etudim/analysis";
import { drawEtudimScene } from "./etudim/plates";

/**
 * Art-directed Etudim plate overlay for full-size deck covers (Home S1 & Deck Detail H1/H2).
 * Synchronizes negative-space placement, ink polarity, studio palette, and protective scrim tint
 * directly with the underlying painting, animating gently only while visible.
 */
export function DeckEtudimOverlay({
  deckName,
  artSrc,
  skin,
  imgRef,
  variant = "card",
  objectPosY,
  showFormula = true,
  onMetrics,
  className,
}: {
  deckName: string;
  artSrc?: string;
  skin?: string | null;
  imgRef?: RefObject<HTMLImageElement | null>;
  variant?: EtudimOverlayVariant;
  objectPosY?: number;
  showFormula?: boolean;
  onMetrics?: (metrics: CoverScrimMetrics) => void;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onMetricsRef = useRef(onMetrics);
  onMetricsRef.current = onMetrics;
  const enabled = supportsEtudimOverlay(skin);
  const scene = pickEtudimScene(deckName);
  const posY = objectPosY ?? (variant === "hero-bleed" ? 0.44 : 0.5);

  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const profile = getEditorialArtProfile(skin);
    let analysis: CoverAnalysis = profile
      ? analysisFromProfile(profile, variant)
      : fallbackAnalysis(variant);
    let ready = !!profile;
    let width = 0;
    let height = 0;
    let topFloorNorm = variant === "hero-bleed" ? 0.36 : variant === "hero-card" ? 0.29 : 0.25;
    let titleTopNorm = 0.05;
    let titleBotNorm = 0.22;
    let t = 0.65;
    let last = performance.now();
    let raf = 0;
    let inView = true;
    let disposed = false;

    const measureTopFloor = () => {
      const cRect = canvas.getBoundingClientRect();
      if (!cRect.height) return;
      const head =
        canvas.parentElement?.querySelector(".home-s1-head, .pdr-h2-card-head") ??
        canvas.parentElement?.parentElement?.querySelector(".pdr-h1-top") ??
        null;
      if (head) {
        const hRect = head.getBoundingClientRect();
        if (hRect.height > 0) {
          titleTopNorm = clamp((hRect.top - cRect.top) / cRect.height, 0.02, 0.20);
          titleBotNorm = clamp((hRect.bottom - cRect.top) / cRect.height, 0.14, 0.38);
          const pad = variant === "hero-bleed" ? 16 : 14;
          topFloorNorm = clamp((hRect.bottom - cRect.top + pad) / cRect.height, 0.20, 0.42);
        }
      }
    };

    const applyHostHarmony = (next: CoverAnalysis) => {
      const metrics = scrimMetricsFrom(next);
      onMetricsRef.current?.(metrics);
      const host = canvas.parentElement;
      if (host && variant === "card") {
        host.style.setProperty("--s1-scrim-rgb", `${metrics.scrimRgb[0]} ${metrics.scrimRgb[1]} ${metrics.scrimRgb[2]}`);
        host.style.setProperty("--s1-top-boost", metrics.topBoost.toFixed(3));
        host.style.setProperty("--s1-bot-boost", metrics.botBoost.toFixed(3));
      }
      // Pure screen blend only on uniformly dark zones where no local bright-patch dark ink can trigger.
      const useScreen = next.polarity === "light" && next.zoneLuma < 0.34 && next.zoneMaxLuma < 0.52;
      canvas.style.mixBlendMode = useScreen ? "screen" : "normal";
      canvas.dataset.etudimPolarity = next.polarity;
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (!w || !h) return false;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pw = Math.round(w * dpr);
      const ph = Math.round(h * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      width = w;
      height = h;
      measureTopFloor();
      return true;
    };

    const paint = () => {
      if (!ready) return;
      if (!width || !height) {
        if (!resize()) return;
      }
      drawEtudimScene(scene, ctx, width, height, t, analysis, variant, topFloorNorm, showFormula);
    };

    const runAnalysisOnImg = (img: HTMLImageElement) => {
      if (disposed || !img.naturalWidth || !img.naturalHeight) return;
      measureTopFloor();
      const aspect = width > 0 && height > 0 ? width / height : variant === "hero-card" ? 278 / 344 : 336 / 434;
      const srcKey = artSrc || img.currentSrc || img.src || deckName;
      let next = analyzeCoverImage(img, srcKey, aspect, posY, variant, topFloorNorm, profile, IDENTITY_FRAMING);

      // Gentle bleed-safe framing shift if an isolated bright orb/plane collides directly with the title block.
      const framing = detectTitleFocalAvoidance(next.lumaGrid, titleTopNorm, titleBotNorm, variant);
      if (img.parentElement === canvas.parentElement) {
        if (framing.zoom > 1.001) {
          img.style.transform = `scale(${framing.zoom.toFixed(3)}) translate(${(framing.txFrac * 100).toFixed(2)}%, ${(framing.tyFrac * 100).toFixed(2)}%)`;
          next = analyzeCoverImage(img, srcKey, aspect, posY, variant, topFloorNorm, profile, framing);
        } else if (img.style.transform) {
          img.style.transform = "";
        }
      }

      analysis = next;
      ready = true;
      applyHostHarmony(analysis);
      canvas.style.opacity = "1";
      paint();
    };

    // Locate the sibling cover <img> (either passed via ref or directly inside the cover container).
    const siblingImg = imgRef?.current ?? canvas.parentElement?.querySelector("img") ?? null;
    let attachedImg: HTMLImageElement | null = null;
    const onImgLoad = () => {
      if (attachedImg) runAnalysisOnImg(attachedImg);
    };
    const onImgError = () => {
      if (disposed) return;
      ready = true;
      applyHostHarmony(analysis);
      canvas.style.opacity = "1";
      paint();
    };

    if (resize() && ready) {
      applyHostHarmony(analysis);
      canvas.style.opacity = "1";
      paint();
    } else {
      canvas.style.opacity = "0";
    }

    if (siblingImg) {
      attachedImg = siblingImg;
      // Keep listening for subsequent load events so async blob: cover swaps on mobile re-analyze cleanly.
      siblingImg.addEventListener("load", onImgLoad);
      siblingImg.addEventListener("error", onImgError);
      if (siblingImg.complete && siblingImg.naturalWidth > 0) {
        runAnalysisOnImg(siblingImg);
      }
    } else if (artSrc) {
      const probe = new Image();
      attachedImg = probe;
      probe.addEventListener("load", onImgLoad, { once: true });
      probe.addEventListener("error", onImgError, { once: true });
      probe.src = artSrc;
    } else {
      ready = true;
      applyHostHarmony(analysis);
      canvas.style.opacity = "1";
      paint();
    }

    const stopLoop = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    const canAnimate = () => ready && inView && !document.hidden && !prefersReducedMotion();

    const tick = (now: number) => {
      raf = 0;
      if (!canAnimate()) return;
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
      last = now;
      t += dt;
      paint();
      raf = requestAnimationFrame(tick);
    };

    const syncLoop = () => {
      if (canAnimate()) {
        if (!raf) {
          last = performance.now();
          raf = requestAnimationFrame(tick);
        }
      } else {
        stopLoop();
      }
    };

    const ro = new ResizeObserver(() => {
      if (resize()) {
        if (attachedImg && attachedImg.complete && attachedImg.naturalWidth > 0) {
          runAnalysisOnImg(attachedImg);
        } else {
          paint();
        }
      }
    });
    ro.observe(canvas);

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          inView = entries.some((entry) => entry.isIntersecting);
          if (inView) paint();
          syncLoop();
        },
        { threshold: 0.05 },
      );
      io.observe(canvas);
    }

    const onVisibility = () => {
      if (!document.hidden) paint();
      syncLoop();
    };
    document.addEventListener("visibilitychange", onVisibility);
    syncLoop();

    return () => {
      disposed = true;
      stopLoop();
      ro.disconnect();
      io?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      if (attachedImg) {
        attachedImg.removeEventListener("load", onImgLoad);
        attachedImg.removeEventListener("error", onImgError);
      }
    };
  }, [enabled, scene, skin, artSrc, imgRef, variant, posY, showFormula, deckName]);

  if (!enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-etudim-scene={scene}
      className={cn(
        "pointer-events-none absolute inset-0 z-[2] h-full w-full transition-opacity duration-200 ease-out",
        className,
      )}
    />
  );
}
