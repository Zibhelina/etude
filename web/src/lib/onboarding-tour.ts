// Pure state, persistence, and responsive positioning logic for Etude's 4-step spotlight onboarding tour.
// Safe in Node unit tests (no required DOM globals).

export const ONBOARDING_TOUR_STORAGE_KEY = "etude.onboarding.tour.v1";
export const ONBOARDING_TOUR_OPEN_EVENT = "etude:onboarding-tour-open";

export type OnboardingTourStatus = "done" | "skipped";

export interface OnboardingTourStep {
  readonly id: "decks" | "market" | "notes" | "agenda";
  readonly selector: string;
  readonly fallbackSelector: string;
  readonly titleKey: string;
  readonly bodyKey: string;
  readonly title: string;
  readonly body: string;
}

export const ONBOARDING_TOUR_STEPS: readonly OnboardingTourStep[] = [
  {
    id: "decks",
    selector: '[data-tour="decks"]',
    fallbackSelector: '[data-tour="more"]',
    titleKey: "tour.steps.decks.title",
    bodyKey: "tour.steps.decks.body",
    title: "Decks & Study",
    body: "Create or review flashcards anytime — manual or Anki .apkg import.",
  },
  {
    id: "market",
    selector: '[data-tour="market"]',
    fallbackSelector: '[data-tour="more"]',
    titleKey: "tour.steps.market.title",
    bodyKey: "tour.steps.market.body",
    title: "Market",
    body: "Explore interactive decks — world maps, piano, periodic table, chess, and more.",
  },
  {
    id: "notes",
    selector: '[data-tour="notes"]',
    fallbackSelector: '[data-tour="more"]',
    titleKey: "tour.steps.notes.title",
    bodyKey: "tour.steps.notes.body",
    title: "Notebook",
    body: "Write plain Markdown notes, KaTeX math, canvases, and boards beside your decks.",
  },
  {
    id: "agenda",
    selector: '[data-tour="agenda"]',
    fallbackSelector: '[data-tour="more"]',
    titleKey: "tour.steps.agenda.title",
    bodyKey: "tour.steps.agenda.body",
    title: "Calendar & Optional AI",
    body: "Pace reviews for exam deadlines, or open Ask whenever you want help (off by default).",
  },
] as const;

export const OPEN_MODAL_OR_MENU_SELECTOR =
  '[role="dialog"], [role="alertdialog"], [role="menu"][data-state="open"], .wg-overlay, .winter-greeting';

export const INTERACTIVE_ENTER_SELECTOR =
  'button, a[href], [role="button"], [role="link"], [role="menuitem"], [role="tab"], summary';

function asElement(target: EventTarget | null): Element | null {
  if (!target || typeof target !== "object") return null;
  if (typeof Element !== "undefined" && target instanceof Element) return target;
  const candidate = target as Partial<Element>;
  return candidate.nodeType === 1 && typeof candidate.closest === "function"
    ? (candidate as Element)
    : null;
}

export function isEditableElement(target: EventTarget | null): boolean {
  const el = asElement(target);
  if (!el) return false;
  if (el.closest(".et-tour-card")) return false;
  if ((el as HTMLElement).isContentEditable) return true;
  return !!el.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]');
}

export function hasOpenModalOrMenu(
  root: Pick<Document, "querySelector"> | null = typeof document !== "undefined" ? document : null,
): boolean {
  return !!root?.querySelector(OPEN_MODAL_OR_MENU_SELECTOR);
}

export function shouldIgnoreTourEnter(target: EventTarget | null): boolean {
  const el = asElement(target);
  if (!el) return false;
  const interactive = el.closest(INTERACTIVE_ENTER_SELECTOR);
  // Ignore Enter on interactive controls outside the tour card (never hijack clicks),
  // and on controls inside the tour card (avoid double-triggering native button activation).
  if (interactive && !interactive.closest(".et-tour-card")) return true;
  return !!interactive;
}

type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

function getStorage(): StorageLike | null {
  try {
    const s = (globalThis as { localStorage?: StorageLike }).localStorage;
    return s && typeof s.getItem === "function" && typeof s.setItem === "function" ? s : null;
  } catch {
    return null;
  }
}

export function getOnboardingTourStatus(): OnboardingTourStatus | null {
  try {
    const raw = getStorage()?.getItem(ONBOARDING_TOUR_STORAGE_KEY);
    return raw === "done" || raw === "skipped" ? raw : null;
  } catch {
    return null;
  }
}

export function hasDismissedOnboardingTour(): boolean {
  return getOnboardingTourStatus() !== null;
}

export function markOnboardingTourStatus(status: OnboardingTourStatus): void {
  try {
    getStorage()?.setItem(ONBOARDING_TOUR_STORAGE_KEY, status);
  } catch {}
}

export function clearOnboardingTourStatus(): void {
  try {
    getStorage()?.removeItem(ONBOARDING_TOUR_STORAGE_KEY);
  } catch {}
}

export function openOnboardingTour(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(ONBOARDING_TOUR_OPEN_EVENT));
  }
}

export function hasExplicitTourQuery(search: string | undefined): boolean {
  if (!search) return false;
  try {
    return new URLSearchParams(search).get("tour") === "1";
  } catch {
    return false;
  }
}

export function shouldAutoStartOnboardingTour(opts: {
  isFreshInstall: boolean;
  phone: boolean;
  path: string;
  sidebarVisible: boolean;
  search?: string;
  webdriver?: boolean;
}): boolean {
  if (opts.phone) return false;
  if (hasExplicitTourQuery(opts.search)) return true;
  if (!opts.isFreshInstall || !opts.sidebarVisible) return false;
  if (opts.webdriver) return false;
  if (opts.path !== "/start" && opts.path !== "/") return false;
  return !hasDismissedOnboardingTour();
}

export interface TourRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface TourCardLayout {
  readonly spotlight: TourRect | null;
  readonly card: {
    readonly left: number;
    readonly top: number;
    readonly placement: "right" | "left" | "bottom" | "center";
    readonly arrowY: number | null;
  };
}

const EDGE_PAD = 12;
const SPOTLIGHT_PAD = 4;
const CARD_GAP = 14;

function clamp(v: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.max(min, Math.min(max, v));
}

export function computeTourLayout(
  targetRect: TourRect | null,
  cardSize: { width: number; height: number },
  viewport: { width: number; height: number },
): TourCardLayout {
  const vw = Math.max(320, viewport.width);
  const vh = Math.max(240, viewport.height);
  const cw = Math.min(cardSize.width, vw - EDGE_PAD * 2);
  const ch = Math.min(cardSize.height, vh - EDGE_PAD * 2);

  if (!targetRect || targetRect.width <= 0 || targetRect.height <= 0) {
    return {
      spotlight: null,
      card: {
        left: Math.round(clamp((vw - cw) / 2, EDGE_PAD, vw - cw - EDGE_PAD)),
        top: Math.round(clamp((vh - ch) / 2, EDGE_PAD, vh - ch - EDGE_PAD)),
        placement: "center",
        arrowY: null,
      },
    };
  }

  const spotLeft = clamp(targetRect.left - SPOTLIGHT_PAD, 2, vw - 4);
  const spotTop = clamp(targetRect.top - SPOTLIGHT_PAD, 2, vh - 4);
  const spotWidth = Math.min(targetRect.width + SPOTLIGHT_PAD * 2, vw - spotLeft - 2);
  const spotHeight = Math.min(targetRect.height + SPOTLIGHT_PAD * 2, vh - spotTop - 2);
  const spotlight: TourRect = {
    left: Math.round(spotLeft),
    top: Math.round(spotTop),
    width: Math.round(spotWidth),
    height: Math.round(spotHeight),
  };

  const targetCenterY = spotlight.top + spotlight.height / 2;
  const maxTop = Math.max(EDGE_PAD, vh - ch - EDGE_PAD);
  const maxLeft = Math.max(EDGE_PAD, vw - cw - EDGE_PAD);

  const rightLeft = spotlight.left + spotlight.width + CARD_GAP;
  if (rightLeft + cw <= vw - EDGE_PAD) {
    const top = Math.round(clamp(targetCenterY - ch / 2, EDGE_PAD, maxTop));
    const arrowY = Math.round(clamp(targetCenterY - top, 18, Math.max(18, ch - 18)));
    return { spotlight, card: { left: Math.round(rightLeft), top, placement: "right", arrowY } };
  }

  const leftEdge = spotlight.left - CARD_GAP - cw;
  if (leftEdge >= EDGE_PAD) {
    const top = Math.round(clamp(targetCenterY - ch / 2, EDGE_PAD, maxTop));
    const arrowY = Math.round(clamp(targetCenterY - top, 18, Math.max(18, ch - 18)));
    return { spotlight, card: { left: Math.round(leftEdge), top, placement: "left", arrowY } };
  }

  const left = Math.round(clamp(spotlight.left, EDGE_PAD, maxLeft));
  const belowTop = spotlight.top + spotlight.height + CARD_GAP;
  const top = Math.round(
    belowTop + ch <= vh - EDGE_PAD
      ? belowTop
      : clamp(spotlight.top - CARD_GAP - ch, EDGE_PAD, maxTop),
  );
  return { spotlight, card: { left, top, placement: "bottom", arrowY: null } };
}
