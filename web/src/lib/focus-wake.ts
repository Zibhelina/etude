// Filters out in-app iframe focus bounces (e.g. Study cards and embedded widgets) and
// coalesces rapid visibilitychange + focus pairs into a single wake notification.

export interface FocusWakeOptions {
  /** Also trigger when the document transitions to `visibilityState === "visible"`. */
  visibility?: boolean;
  /** Minimum milliseconds between consecutive callbacks for this subscriber (default: 1500). */
  cooldownMs?: number;
}

interface Subscriber {
  fn: () => void;
  visibility: boolean;
  cooldownMs: number;
  lastRunAt: number;
}

export interface FocusWakeTarget {
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
}

export interface FocusWakeElement {
  readonly tagName?: string;
  readonly isConnected?: boolean;
  readonly contentWindow?: FocusWakeTarget | null;
}

export interface FocusWakeDocument extends FocusWakeTarget {
  readonly activeElement: FocusWakeElement | null;
  readonly visibilityState: string;
  hasFocus?: () => boolean;
}

const IFRAME_ECHO_WINDOW_MS = 300;
const DEFAULT_COOLDOWN_MS = 1500;

export function createFocusWakeTracker(
  win: FocusWakeTarget | undefined,
  doc: FocusWakeDocument | undefined,
  now: () => number = Date.now,
  opts: { allowSynthetic?: boolean } = {},
) {
  const allowSynthetic = Boolean(opts.allowSynthetic);
  const subscribers = new Set<Subscriber>();
  let attached = false;
  let blurredIntoIframe = false;
  let blurredIframe: FocusWakeElement | null = null;
  let iframeBlurCleanup: (() => void) | null = null;
  let iframeCheckTimer: ReturnType<typeof setTimeout> | null = null;
  let wasHidden = false;
  let lastIframeBounceAt = 0;
  let lastExternalBlurAt = 0;

  const clearIframeWatch = () => {
    if (iframeCheckTimer !== null) {
      clearTimeout(iframeCheckTimer);
      iframeCheckTimer = null;
    }
    if (iframeBlurCleanup) {
      iframeBlurCleanup();
      iframeBlurCleanup = null;
    }
    blurredIframe = null;
  };

  const notify = (isVisibility: boolean) => {
    const t = now();
    for (const sub of [...subscribers]) {
      if (isVisibility && !sub.visibility) continue;
      if (sub.cooldownMs > 0 && sub.lastRunAt > 0 && t - sub.lastRunAt < sub.cooldownMs) continue;
      sub.lastRunAt = t;
      sub.fn();
    }
  };

  const onBlur = () => {
    clearIframeWatch();
    const active = doc?.activeElement ?? null;
    const tag = active?.tagName;
    if (tag && tag.toUpperCase() === "IFRAME") {
      blurredIntoIframe = true;
      blurredIframe = active;
      try {
        const cw = active?.contentWindow;
        if (cw && typeof cw.addEventListener === "function") {
          const onIframeBlur = () => {
            if (iframeCheckTimer !== null) clearTimeout(iframeCheckTimer);
            iframeCheckTimer = setTimeout(() => {
              iframeCheckTimer = null;
              if (doc && typeof doc.hasFocus === "function" && !doc.hasFocus()) {
                blurredIntoIframe = false;
                clearIframeWatch();
                lastExternalBlurAt = now();
              }
            }, 0);
          };
          cw.addEventListener("blur", onIframeBlur);
          iframeBlurCleanup = () => {
            try {
              cw.removeEventListener("blur", onIframeBlur);
            } catch {}
          };
        }
      } catch {
        // Cross-origin or opaque-origin sandboxed iframe: rely on isConnected + visibilitychange.
      }
    } else {
      blurredIntoIframe = false;
      lastExternalBlurAt = now();
    }
  };

  const onVisibilityChange = () => {
    if (!doc) return;
    if (doc.visibilityState === "hidden") {
      blurredIntoIframe = false;
      clearIframeWatch();
      lastIframeBounceAt = 0;
      wasHidden = true;
    } else if (doc.visibilityState === "visible") {
      blurredIntoIframe = false;
      clearIframeWatch();
      lastIframeBounceAt = 0;
      wasHidden = false;
      notify(true);
    }
  };

  const onFocus = (e?: Event) => {
    const t = now();
    const synthetic = allowSynthetic && e?.isTrusted === false;
    const iframeStillMounted = blurredIframe?.isConnected !== false;
    if (!wasHidden && !synthetic) {
      if (blurredIntoIframe && iframeStillMounted) {
        blurredIntoIframe = false;
        clearIframeWatch();
        lastIframeBounceAt = t;
        return;
      }
      if (lastIframeBounceAt > 0 && t - lastIframeBounceAt < IFRAME_ECHO_WINDOW_MS && lastExternalBlurAt < lastIframeBounceAt) {
        return;
      }
    }
    blurredIntoIframe = false;
    clearIframeWatch();
    wasHidden = false;
    notify(false);
  };

  const onAppState = (e: Event) => {
    const isActive = (e as CustomEvent<{ isActive?: boolean }>).detail?.isActive;
    if (isActive === false) {
      blurredIntoIframe = false;
      clearIframeWatch();
      lastIframeBounceAt = 0;
      wasHidden = true;
    } else if (isActive === true) {
      blurredIntoIframe = false;
      clearIframeWatch();
      lastIframeBounceAt = 0;
      wasHidden = false;
      notify(true);
    }
  };

  const attach = () => {
    if (attached || !win) return;
    attached = true;
    win.addEventListener("blur", onBlur);
    win.addEventListener("focus", onFocus);
    win.addEventListener("etude:app-state", onAppState);
    doc?.addEventListener("visibilitychange", onVisibilityChange);
  };

  const detach = () => {
    if (!attached || !win) return;
    attached = false;
    win.removeEventListener("blur", onBlur);
    win.removeEventListener("focus", onFocus);
    win.removeEventListener("etude:app-state", onAppState);
    doc?.removeEventListener("visibilitychange", onVisibilityChange);
    blurredIntoIframe = false;
    clearIframeWatch();
    wasHidden = false;
    lastIframeBounceAt = 0;
    lastExternalBlurAt = 0;
  };

  const subscribe = (fn: () => void, options: FocusWakeOptions = {}): (() => void) => {
    const sub: Subscriber = {
      fn,
      visibility: Boolean(options.visibility),
      cooldownMs: options.cooldownMs ?? DEFAULT_COOLDOWN_MS,
      lastRunAt: 0,
    };
    subscribers.add(sub);
    attach();
    return () => {
      subscribers.delete(sub);
      if (subscribers.size === 0) detach();
    };
  };

  return { subscribe };
}

const defaultTracker = createFocusWakeTracker(
  typeof window === "undefined" ? undefined : window,
  typeof document === "undefined" ? undefined : document,
  Date.now,
  { allowSynthetic: typeof window !== "undefined" },
);

/**
 * Subscribe to real external window-focus (and optionally visibility-restore) wakes.
 * Ignores focus bounces returning from in-app iframes and deduplicates rapid wake pairs.
 */
export function onWindowWake(fn: () => void, options?: FocusWakeOptions): () => void {
  return defaultTracker.subscribe(fn, options);
}
