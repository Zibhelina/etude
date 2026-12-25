// Phone navigation state: the More hub catalog, last Notebook route memory, and cross-surface
// events (opening the full-screen blur drawer or jumping directly into a specific Ask conversation).
export const PHONE_DRAWER_EVENT = "etude:phone-drawer";
export const PHONE_ASK_EVENT = "etude:phone-ask";
export const PHONE_ASK_POPUP_EVENT = "etude:phone-ask-popup";
export const PHONE_CHAT_STATE_EVENT = "etude:phone-chat-state";
export const LAST_NOTES_KEY = "etude.phone.lastNotes";

export interface PhoneAskPopupDetail {
  open: boolean;
  prefill?: string;
}

export function openPhoneAskPopup(prefill?: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<PhoneAskPopupDetail>(PHONE_ASK_POPUP_EVENT, { detail: { open: true, prefill } }));
}

export type HubId =
  | "courses"
  | "games"
  | "study"
  | "browse"
  | "stats"
  | "agenda"
  | "types"
  | "market"
  | "settings"
  | "archive";

export interface HubItem {
  id: HubId;
  /** i18n keys: the destination name and its one-line description. */
  labelKey: string;
  subKey: string;
  to: string;
  match: (path: string) => boolean;
  /** Keywords matched by the More hub quick search. */
  keywords: string;
}

export const HUB_ITEMS: HubItem[] = [
  {
    id: "courses",
    labelKey: "shell.nav.courses",
    subKey: "shell.more.coursesSub",
    to: "/courses",
    match: (p) => p === "/courses" || p === "/course",
    keywords: "courses lessons curriculum videos interactive labs calculus chemistry mortgage finance real estate",
  },
  {
    id: "games",
    labelKey: "shell.nav.games",
    subKey: "shell.more.gamesSub",
    to: "/games",
    match: (p) => p === "/games" || p.startsWith("/games/"),
    keywords: "games sinuca pool billiards 8-ball 9-ball play arcade break",
  },
  {
    id: "study",
    labelKey: "decks.common.practice",
    subKey: "shell.more.practiceSub",
    to: "/study",
    match: (p) => p === "/study" || p === "/watch",
    keywords: "study review cards practice session",
  },
  {
    id: "browse",
    labelKey: "shell.nav.browse",
    subKey: "shell.more.browseSub",
    to: "/browse",
    match: (p) => p === "/browse",
    keywords: "browse cards search filter edit",
  },
  {
    id: "stats",
    labelKey: "shell.nav.stats",
    subKey: "shell.more.statsSub",
    to: "/stats",
    match: (p) => p === "/stats",
    keywords: "stats statistics progress heatmap streak retention",
  },
  {
    id: "agenda",
    labelKey: "shell.nav.agenda",
    subKey: "shell.more.agendaSub",
    to: "/agenda",
    match: (p) => p === "/agenda",
    keywords: "agenda schedule calendar exams deadlines due",
  },
  {
    id: "types",
    labelKey: "shell.nav.cardTypes",
    subKey: "shell.more.typesSub",
    to: "/types",
    match: (p) => p.startsWith("/types"),
    keywords: "types templates code html custom cards",
  },
  {
    id: "market",
    labelKey: "shell.nav.market",
    subKey: "shell.more.marketSub",
    to: "/market",
    match: (p) => p === "/market",
    keywords: "market store decks themes plugins community",
  },
  {
    id: "settings",
    labelKey: "shell.nav.settings",
    subKey: "shell.more.settingsSub",
    to: "/settings",
    match: (p) => p === "/settings",
    keywords: "settings customize appearance theme accent ai sync account",
  },
  {
    id: "archive",
    labelKey: "shell.nav.archive",
    subKey: "shell.more.archiveSub",
    to: "/archive",
    match: (p) => p === "/archive",
    keywords: "archive archived hidden decks",
  },
];

export type PhoneDrawerMode = "search" | "history";
export type PhoneDrawerDetail = boolean | { open: boolean; mode?: PhoneDrawerMode };

/** Root hub routes that host the Split Floating Liquid Glass Dock (no hamburger chrome). */
export const PHONE_DOCK_HUBS = ["/start", "/", "/notes", "/more"] as const;

export function isPhoneDockVisible(path: string, params?: URLSearchParams): boolean {
  if (path === "/start" || path === "/" || path === "/more") return true;
  if (path === "/notes") return !(params && params.get("id"));
  return false;
}

/** Top-level phone screens (legacy helper kept for callers). */
const TOP_PATHS = new Set(["/start", "/", "/courses", "/games", "/notes", "/ask", "/more", "/stats", "/browse", "/agenda", "/calendar", "/market", "/types", "/settings", "/archive"]);

export function isPhoneTopPath(path: string): boolean {
  return TOP_PATHS.has(path) || path === "/types";
}

export function openPhoneDrawer(mode?: PhoneDrawerMode) {
  window.dispatchEvent(new CustomEvent<PhoneDrawerDetail>(PHONE_DRAWER_EVENT, { detail: mode ? { open: true, mode } : { open: true } }));
}

export function closePhoneDrawer() {
  window.dispatchEvent(new CustomEvent<PhoneDrawerDetail>(PHONE_DRAWER_EVENT, { detail: false }));
}

/** Tracks which root hub pushed `/ask` so `/ask`'s Back chevron returns cleanly (default `/start`). */
let phoneAskCaller = "/start";

export function recordPhoneAskCaller(path: string) {
  if (path === "/start" || path === "/" || path === "/notes" || path === "/more") {
    phoneAskCaller = path;
  }
}

export function getPhoneAskCaller(): string {
  return phoneAskCaller;
}

/** Pending conversation id requested before /ask mounted. */
let pendingPhoneConv: { conv: string | null; fresh?: boolean } | null = null;

export function takePendingPhoneChat(): { conv: string | null; fresh?: boolean } | null {
  const v = pendingPhoneConv;
  pendingPhoneConv = null;
  return v;
}

export function openPhoneChat(conv: string | null, opts?: { fresh?: boolean }) {
  pendingPhoneConv = { conv, fresh: opts?.fresh };
  setActivePhoneConvId(conv);
  window.dispatchEvent(new CustomEvent(PHONE_ASK_EVENT, { detail: { conv, fresh: opts?.fresh } }));
}

export function peekPendingPhoneChat(): { conv: string | null; fresh?: boolean } | null {
  return pendingPhoneConv;
}

/** Live active & locally running conversation tracking for the phone drawer (instant highlight + spinners). */
let activePhoneConvId: string | null | undefined = undefined;
/** When each was marked here. */
const localRunningConvs = new Map<string, number>();

export function getActivePhoneConvId(): string | null {
  if (activePhoneConvId !== undefined) return activePhoneConvId;
  try {
    return localStorage.getItem("etude.agent.conversation");
  } catch {
    return null;
  }
}

export function setActivePhoneConvId(id: string | null) {
  if (activePhoneConvId === id) return;
  activePhoneConvId = id;
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(PHONE_CHAT_STATE_EVENT));
}

export function setLocalRunningConv(id: string | null, running: boolean) {
  if (!id) return;
  const had = localRunningConvs.has(id);
  if (running === had) return;
  if (running) localRunningConvs.set(id, Date.now());
  else localRunningConvs.delete(id);
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(PHONE_CHAT_STATE_EVENT));
}

export function getLocalRunningConvs(): string[] {
  return [...localRunningConvs.keys()];
}

/** Drops marks for replies that ended while nobody here was following them. A turn just started may not be listed yet. */
export function settleLocalRunningConvs(serverRunning: string[], askedAt: number, grace = 10_000) {
  const running = new Set(serverRunning);
  let changed = false;
  for (const [id, at] of localRunningConvs) {
    if (running.has(id) || at > askedAt - grace) continue;
    localRunningConvs.delete(id);
    changed = true;
  }
  if (changed && typeof window !== "undefined") window.dispatchEvent(new CustomEvent(PHONE_CHAT_STATE_EVENT));
}

/** Records a tapped tile/row's viewport center so the next phone screen zooms smoothly out of it. */
let pendingOrigin: { x: number; y: number; at: number } | null = null;

export function setPhoneTransitionOrigin(el: HTMLElement | null) {
  if (!el || typeof window === "undefined") return;
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const x = Math.round(((r.left + r.width / 2) / Math.max(1, window.innerWidth)) * 100);
  const y = Math.round(((r.top + r.height / 2) / Math.max(1, window.innerHeight)) * 100);
  pendingOrigin = { x: Math.min(90, Math.max(10, x)), y: Math.min(90, Math.max(10, y)), at: performance.now() };
}

export function takePhoneTransitionOrigin(): { x: number; y: number } | null {
  const o = pendingOrigin;
  pendingOrigin = null;
  if (!o || performance.now() - o.at > 600) return null;
  return { x: o.x, y: o.y };
}

/** Directional iOS push / pop hint consumed by the next phone screen or subview transition. */
export type PhoneNavDir = "push" | "pop";
let pendingNavDir: { dir: PhoneNavDir; at: number } | null = null;

export function setPhoneNavDir(dir: PhoneNavDir) {
  pendingNavDir = { dir, at: performance.now() };
}

export function takePhoneNavDir(): PhoneNavDir | null {
  const d = pendingNavDir;
  pendingNavDir = null;
  if (!d || performance.now() - d.at > 700) return null;
  return d.dir;
}

/** Tracks which hub pushed a sub-screen so its top-left glass button renders a 1-tap Back chevron. */
const SUB_SCREEN_PATHS = new Set(["/courses", "/games", "/study", "/watch", "/browse", "/stats", "/agenda", "/calendar", "/types", "/market", "/settings", "/archive"]);
let phoneReturnTarget: string | null = null;

export function markOpenedFromMore() {
  phoneReturnTarget = "/more";
}

export function markOpenedFromHub(hub: string) {
  phoneReturnTarget = hub;
}

export function clearOpenedFromMore() {
  phoneReturnTarget = null;
}

export function clearPhoneReturnTarget() {
  phoneReturnTarget = null;
}

export function getPhoneReturnTarget(path: string): string | null {
  if (!phoneReturnTarget) return null;
  if (SUB_SCREEN_PATHS.has(path) || path.startsWith("/types/")) return phoneReturnTarget;
  return null;
}

export function isOpenedFromMore(path: string): boolean {
  return getPhoneReturnTarget(path) === "/more";
}

function resolveTouchElement(target: EventTarget | null): Element | null {
  if (!target || typeof target !== "object") return null;
  if ("closest" in target && typeof (target as Element).closest === "function") return target as Element;
  if ("parentElement" in target) return (target as Node).parentElement;
  return null;
}

function computedStyleOf(el: Element): CSSStyleDeclaration | null {
  const view = el.ownerDocument?.defaultView;
  if (view && typeof view.getComputedStyle === "function") return view.getComputedStyle(el);
  return typeof getComputedStyle === "function" ? getComputedStyle(el) : null;
}

/**
 * True when a touch target lives inside a 2D pan/zoom/draw/game/drag surface that owns touch
 * gestures everywhere (including near the left bezel), so the phone drawer/back swipe must never
 * hijack panning inside it.
 */
export function shouldBlockPhoneDrawerSwipe(target: EventTarget | null): boolean {
  const start = resolveTouchElement(target);
  if (!start) return false;
  if (start.closest('canvas, .excalidraw, [data-no-swipe="all"]')) return true;
  let el: Element | null = start;
  const doc = start.ownerDocument;
  while (el && el !== doc?.body && el !== doc?.documentElement) {
    const style = computedStyleOf(el);
    if (style?.touchAction === "none") return true;
    el = el.parentElement;
  }
  return false;
}

/** True when a touch target owns horizontal gestures (sliders, inputs, carousels, scrollers, canvas). */
export function shouldIgnoreFullScreenSwipe(target: EventTarget | null): boolean {
  const start = resolveTouchElement(target);
  if (!start) return false;
  if (shouldBlockPhoneDrawerSwipe(start)) return true;
  if (
    start.closest(
      'input, textarea, select, [contenteditable="true"], [role="slider"], [data-slot="slider"], [role="dialog"], iframe, [data-agent-composer], [data-agent-carousel], [data-no-swipe], [data-grab]',
    )
  ) {
    return true;
  }
  let el: Element | null = start;
  const doc = start.ownerDocument;
  while (el && el !== doc?.body && el !== doc?.documentElement) {
    if (el.scrollWidth > el.clientWidth + 2) {
      const ox = computedStyleOf(el)?.overflowX;
      if (ox === "auto" || ox === "scroll") return true;
    }
    el = el.parentElement;
  }
  return false;
}
