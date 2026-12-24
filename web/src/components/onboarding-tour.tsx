import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowRight, Check, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import {
  computeTourLayout,
  hasExplicitTourQuery,
  hasOpenModalOrMenu,
  isEditableElement,
  markOnboardingTourStatus,
  ONBOARDING_TOUR_OPEN_EVENT,
  ONBOARDING_TOUR_STEPS,
  shouldAutoStartOnboardingTour,
  shouldIgnoreTourEnter,
  type TourCardLayout,
  type TourRect,
} from "@/lib/onboarding-tour";
import "./onboarding-tour.css";

const DEFAULT_CARD_SIZE = { width: 312, height: 148 };

function getZoomFactor(): number {
  const z = Number.parseFloat(document.documentElement.style.zoom);
  return Number.isFinite(z) && z > 0 ? z : 1;
}

function measureTarget(selector: string, fallbackSelector: string): TourRect | null {
  const el =
    document.querySelector<HTMLElement>(selector) ??
    document.querySelector<HTMLElement>(fallbackSelector);
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const zoom = getZoomFactor();
  return {
    left: rect.left / zoom,
    top: rect.top / zoom,
    width: rect.width / zoom,
    height: rect.height / zoom,
  };
}

export interface OnboardingTourProps {
  ready: boolean;
  isFreshInstall: boolean;
  phone: boolean;
  path: string;
  search: string;
  sidebarMode: "open" | "rail" | "none";
  onEnsureSidebar(): void;
  /** Asked for before this was loaded: start right away. */
  initialOpen?: boolean;
}

export const OnboardingTour = memo(function OnboardingTour({
  ready,
  isFreshInstall,
  phone,
  path,
  search,
  sidebarMode,
  onEnsureSidebar,
  initialOpen = false,
}: OnboardingTourProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [positioned, setPositioned] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [layout, setLayout] = useState<TourCardLayout>(() =>
    computeTourLayout(null, DEFAULT_CARD_SIZE, {
      width: typeof window === "undefined" ? 1280 : window.innerWidth,
      height: typeof window === "undefined" ? 800 : window.innerHeight,
    }),
  );
  const cardRef = useRef<HTMLDivElement>(null);
  const autoTriggeredRef = useRef(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const shouldFocusCardRef = useRef(false);

  const restoreFocus = useCallback(() => {
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    shouldFocusCardRef.current = false;
    if (target && target.isConnected) {
      target.focus({ preventScroll: true });
    }
  }, []);

  const dismiss = useCallback((status: "done" | "skipped") => {
    markOnboardingTourStatus(status);
    setOpen(false);
    setPositioned(false);
    restoreFocus();
  }, [restoreFocus]);

  const startTour = useCallback(() => {
    const active = document.activeElement;
    returnFocusRef.current = active instanceof HTMLElement ? active : null;
    shouldFocusCardRef.current = true;
    if (sidebarMode === "none") onEnsureSidebar();
    setPositioned(false);
    setStepIndex(0);
    setOpen(true);
  }, [sidebarMode, onEnsureSidebar]);

  const startNowRef = useRef(initialOpen);
  useEffect(() => {
    if (!startNowRef.current || phone) return;
    startNowRef.current = false;
    startTour();
  }, [phone, startTour]);

  // Listen for explicit "Quick tour" manual replay events.
  useEffect(() => {
    if (phone) return;
    const onOpen = () => startTour();
    window.addEventListener(ONBOARDING_TOUR_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(ONBOARDING_TOUR_OPEN_EVENT, onOpen);
  }, [phone, startTour]);

  // Gentle auto-start once for brand-new desktop/web users (never nags returning users or breaks headless E2E).
  useEffect(() => {
    if (!ready || open || autoTriggeredRef.current) return;
    const explicit = hasExplicitTourQuery(search);
    const eligible = shouldAutoStartOnboardingTour({
      isFreshInstall,
      phone,
      path,
      sidebarVisible: sidebarMode !== "none",
      search,
      webdriver: typeof navigator !== "undefined" && navigator.webdriver === true,
    });
    if (!eligible) return;
    const timer = window.setTimeout(() => {
      if (!explicit && (hasOpenModalOrMenu() || isEditableElement(document.activeElement))) return;
      if (sidebarMode === "none" && explicit) onEnsureSidebar();
      if (explicit) {
        const active = document.activeElement;
        returnFocusRef.current = active instanceof HTMLElement ? active : null;
        shouldFocusCardRef.current = true;
      } else {
        returnFocusRef.current = null;
        shouldFocusCardRef.current = false;
      }
      autoTriggeredRef.current = true;
      setPositioned(false);
      setStepIndex(0);
      setOpen(true);
    }, explicit ? 180 : 650);
    return () => window.clearTimeout(timer);
  }, [ready, open, isFreshInstall, phone, path, search, sidebarMode, onEnsureSidebar]);

  // Hide cleanly if viewport switches to phone or enters full study/embed.
  useEffect(() => {
    if (!open) return;
    if (phone || path === "/embed" || path === "/study" || path === "/watch") {
      returnFocusRef.current = null;
      shouldFocusCardRef.current = false;
      setPositioned(false);
      setOpen(false);
    }
  }, [open, phone, path]);

  const step = ONBOARDING_TOUR_STEPS[stepIndex] ?? ONBOARDING_TOUR_STEPS[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === ONBOARDING_TOUR_STEPS.length - 1;

  const updateLayout = useCallback(() => {
    const zoom = getZoomFactor();
    const cardEl = cardRef.current;
    const cardRect = cardEl?.getBoundingClientRect();
    const cardSize =
      cardRect && cardRect.width > 0 && cardRect.height > 0
        ? { width: cardRect.width / zoom, height: cardRect.height / zoom }
        : DEFAULT_CARD_SIZE;
    const viewport = {
      width: window.innerWidth / zoom,
      height: window.innerHeight / zoom,
    };
    const target = measureTarget(step.selector, step.fallbackSelector);
    setLayout(computeTourLayout(target, cardSize, viewport));
    setPositioned(true);
  }, [step.selector, step.fallbackSelector]);

  useLayoutEffect(() => {
    if (!open) return;
    updateLayout();
    const raf = requestAnimationFrame(updateLayout);
    const sb = document.querySelector<HTMLElement>("[data-shell-sidebar]");
    const nav = sb?.querySelector<HTMLElement>("nav");
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(updateLayout);
      if (sb) ro.observe(sb);
      if (cardRef.current) ro.observe(cardRef.current);
    }
    window.addEventListener("resize", updateLayout, { passive: true });
    window.addEventListener("scroll", updateLayout, true);
    window.addEventListener("etude:zoom", updateLayout);
    sb?.addEventListener("transitionend", updateLayout);
    nav?.addEventListener("scroll", updateLayout, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener("resize", updateLayout);
      window.removeEventListener("scroll", updateLayout, true);
      window.removeEventListener("etude:zoom", updateLayout);
      sb?.removeEventListener("transitionend", updateLayout);
      nav?.removeEventListener("scroll", updateLayout);
    };
  }, [open, stepIndex, sidebarMode, path, updateLayout]);

  // Focus the tour card once positioned when explicitly opened ("Quick tour" or ?tour=1).
  useEffect(() => {
    if (!open || !positioned || !shouldFocusCardRef.current) return;
    shouldFocusCardRef.current = false;
    cardRef.current?.focus({ preventScroll: true });
  }, [open, positioned]);

  // Full keyboard navigation (Esc = Skip, Enter/ArrowRight = Next, ArrowLeft = Back) without hijacking text inputs or interactive controls.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") {
        if (hasOpenModalOrMenu()) return;
        e.preventDefault();
        dismiss("skipped");
        return;
      }
      if (isEditableElement(e.target) || hasOpenModalOrMenu()) return;
      if (e.key === "ArrowRight" || e.key === "Enter") {
        if (e.key === "Enter" && shouldIgnoreTourEnter(e.target)) return;
        e.preventDefault();
        if (isLast) dismiss("done");
        else setStepIndex((i) => Math.min(ONBOARDING_TOUR_STEPS.length - 1, i + 1));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setStepIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, isLast, dismiss]);

  if (!open || typeof document === "undefined") return null;

  const stepTitle = t(step.titleKey);
  const stepBody = t(step.bodyKey);

  return createPortal(
    <div className="et-tour-layer" data-onboarding-tour data-tour-step={step.id}>
      {positioned && layout.spotlight && (
        <div
          aria-hidden="true"
          className="et-tour-spotlight"
          style={{
            left: layout.spotlight.left,
            top: layout.spotlight.top,
            width: layout.spotlight.width,
            height: layout.spotlight.height,
          }}
        />
      )}
      <div
        ref={cardRef}
        tabIndex={-1}
        role="region"
        aria-label={t("tour.ariaLabel", { title: stepTitle })}
        className="et-tour-card"
        data-placement={layout.card.placement}
        data-positioned={positioned ? "true" : "false"}
        style={{
          left: layout.card.left,
          top: layout.card.top,
          ...(positioned ? undefined : { opacity: 0, pointerEvents: "none" }),
        }}
      >
        {layout.card.arrowY !== null && (layout.card.placement === "right" || layout.card.placement === "left") && (
          <span
            aria-hidden="true"
            className="et-tour-caret"
            style={{ top: layout.card.arrowY }}
          />
        )}
        <div className="et-tour-head">
          <h3 className="et-tour-title">{stepTitle}</h3>
          <div className="et-tour-meta">
            <span
              className="et-tour-step"
              aria-label={t("tour.stepProgress", { current: stepIndex + 1, total: ONBOARDING_TOUR_STEPS.length })}
            >
              {stepIndex + 1}/{ONBOARDING_TOUR_STEPS.length}
            </span>
            <button
              type="button"
              className="et-tour-close"
              aria-label={t("tour.skipAria")}
              title={t("tour.skipTitle")}
              onClick={() => dismiss("skipped")}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </div>

        <p className="et-tour-body">{stepBody}</p>

        <div className="et-tour-progress" aria-hidden="true">
          {ONBOARDING_TOUR_STEPS.map((s, idx) => (
            <span key={s.id} className="et-tour-seg" data-active={idx <= stepIndex} />
          ))}
        </div>

        <div className="et-tour-foot">
          <button
            type="button"
            className="et-tour-skip"
            onClick={() => dismiss("skipped")}
          >
            {t("tour.skip")}
            <kbd className="et-tour-kbd">Esc</kbd>
          </button>

          <div className="et-tour-nav">
            {!isFirst && (
              <button
                type="button"
                className="et-tour-btn et-tour-btn-ghost"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              >
                <ArrowLeft size={13} aria-hidden="true" />
                {t("tour.back")}
              </button>
            )}
            <button
              type="button"
              className="et-tour-btn et-tour-btn-primary"
              onClick={() => {
                if (isLast) dismiss("done");
                else setStepIndex((i) => Math.min(ONBOARDING_TOUR_STEPS.length - 1, i + 1));
              }}
            >
              {isLast ? (
                <>
                  {t("tour.done")}
                  <Check size={13} aria-hidden="true" />
                </>
              ) : (
                <>
                  {t("tour.next")}
                  <ArrowRight size={13} aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
});
