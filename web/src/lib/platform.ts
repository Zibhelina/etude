// Where Etude is running, read from the Capacitor bridge when there is one (no Capacitor import).
// Store rules follow from it. The store apps sell one thing, Etude Sync, through Apple In-App
// Purchase or Google Play Billing (lib/storekit.ts, prices from the store); everything else bought on etude.study stays out of
// the apps: purchased decks show as a library only (no prices, no buy buttons, no links to buy), and
// nothing points to the website to pay. The desktop app and the browser link to etude.study.

type CapacitorGlobal = { isNativePlatform?: () => boolean; getPlatform?: () => string };

const cap = (): CapacitorGlobal | undefined => (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor;

/** True inside the iOS or Android app. */
export function isNativeApp(): boolean {
  const c = cap();
  if (!c) return false;
  if (typeof c.isNativePlatform === "function") return !!c.isNativePlatform();
  const p = c.getPlatform?.();
  return p === "ios" || p === "android";
}

/** "ios", "android", or "web" (desktop app and browsers). */
export function nativePlatform(): "ios" | "android" | "web" {
  if (!isNativeApp()) return "web";
  const p = cap()?.getPlatform?.();
  return p === "ios" || p === "android" ? p : "web";
}

export const isIOSApp = () => nativePlatform() === "ios";
export const isAndroidApp = () => nativePlatform() === "android";

/** Website prices, buy buttons and links to checkout or billing pages. Off in the store apps (App Store Sync is lib/storekit.ts). */
export const canShowPurchases = () => !isNativeApp();

// The Sync server's messages are written for the website ("needs an active subscription", "Buy this
// deck"). In the store apps they become plain account facts, with nothing about buying.
const STORE_SAFE: Record<string, { text: string; key: string }> = {
  sync_required: { text: "Sync isn't active on this account. Your local data is untouched.", key: "error.syncRequired" },
  no_subscription: { text: "Sync isn't active on this account.", key: "error.noSubscription" },
  already_subscribed: { text: "Sync is already active on this account.", key: "error.alreadySubscribed" },
  not_owned: { text: "This deck isn't on your account.", key: "error.notOwned" },
};

/** A server or sync error message as the app may show it: unchanged on desktop and the web, neutral in the store apps. */
export function storeSafeMessage(message: string, code?: string | null, native = isNativeApp(), translate?: (key: string) => string): string {
  const say = ({ text, key }: { text: string; key: string }) => {
    const localized = translate?.(key);
    return localized && localized !== key ? localized : text;
  };
  if (!native) return message;
  // App Store and Google Play purchase errors are written for the app already.
  if (code && (code.startsWith("apple_") || code.startsWith("google_"))) return message;
  if (code && STORE_SAFE[code]) return say(STORE_SAFE[code]);
  if (!/subscri|\bbuy\b|purchas|checkout|billing|pric(e|ing)|US\$|top[ -]?up|(?:add|get|recharge)\s+(?:more\s+)?(?:credits|funds)/i.test(message)) return message;
  if (/paused/i.test(message)) return say({ text: "Sync is paused on this account. Your local data is untouched.", key: "error.storeSyncPaused" });
  if (/sync/i.test(message)) return say(STORE_SAFE.sync_required);
  return say({ text: "This isn't available on this account.", key: "error.storeUnavailable" });
}

/**
 * How the desktop app gets new versions: "self" downloads and installs on restart, "link" points to
 * the download, "system" comes with the system's updates (the AUR), "none" is a checkout (git).
 */
export type DesktopUpdateState = { mode: "self" | "link" | "system" | "none"; version: string; latest: string | null; ready: boolean; percent: number | null; checked: string | null; error?: string };
export type DesktopCommandState = { path: string | null; ours: boolean; canInstall: boolean; note: string; error?: string };

export type DesktopTelemetry = {
  pending(): Promise<{ kind: string; message: string; stack?: string }[]>;
};

export type DesktopWebBridge = {
  partition: string;
  takeLinks(on: boolean): Promise<void>;
  /** Whether pages show their light or dark look ("system": what the computer says). */
  scheme(s: "light" | "dark" | "system"): Promise<void>;
  onOpen(callback: (d: { url: string; guest: number | null; background?: boolean }) => void): () => void;
  onKey(callback: (d: { key: string; code: string; ctrl: boolean; meta: boolean; alt: boolean; shift: boolean; guest: number }) => void): () => void;
  outside(url: string): Promise<void>;
};

/** What the desktop app lets the page ask for (desktop/preload.cjs); undefined in browsers and the phone apps. */
export type DesktopBridge = {
  platform: string;
  pickFolder(): Promise<string | null>;
  showLogs(): Promise<void>;
  newWindow?(path: string): Promise<void>;
  retry?(): Promise<void>;
  updates: { status(check?: boolean): Promise<DesktopUpdateState>; restart(): Promise<void>; onChange(callback: (s: DesktopUpdateState) => void): () => void };
  telemetry?: DesktopTelemetry;
  web?: DesktopWebBridge;
  command: { status(): Promise<DesktopCommandState>; install(): Promise<DesktopCommandState> };
  zoom?: { get(): Promise<number>; set(factor: number): Promise<number>; onChange(callback: (factor: number) => void): () => void };
  locale?: {
    get(): Promise<{ pref: string; system: string; allowPseudo?: boolean }>;
    set(pref: string): Promise<{ pref: string; locale: string }>;
    onChange(callback: (state: { pref: string; locale: string }) => void): () => void;
  };
};
export const desktopApp = (): DesktopBridge | undefined => (globalThis as { etudeDesktop?: DesktopBridge }).etudeDesktop;
