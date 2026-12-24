// Tracks waiting service worker updates for the web edition (etude.study/app/) so returning
// tabs can activate a newly installed build on user click without auto-reloading mid-session.

export const WEB_UPDATE_EVENT = "etude:web-update";
export const BACKGROUND_UPDATE_MS = 5 * 60 * 1000;

export interface WebUpdateHandle {
  readonly ready: boolean;
  apply(): void;
}

export interface SwWorkerLike {
  readonly state: string;
  postMessage(message: unknown): void;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
  removeEventListener?(type: string, listener: EventListenerOrEventListenerObject): void;
}

export interface SwRegistrationLike {
  readonly installing: SwWorkerLike | null;
  readonly waiting: SwWorkerLike | null;
  update(): Promise<unknown>;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
  removeEventListener?(type: string, listener: EventListenerOrEventListenerObject): void;
}

export interface SwContainerLike {
  readonly controller: unknown;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
  removeEventListener?(type: string, listener: EventListenerOrEventListenerObject): void;
}

export interface SwDocumentLike {
  readonly visibilityState: string;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
  removeEventListener?(type: string, listener: EventListenerOrEventListenerObject): void;
}

export interface SwUpdateEnv {
  sw: SwContainerLike;
  doc?: SwDocumentLike;
  dispatch?: (handle: WebUpdateHandle) => void;
  reload?: () => void;
  now?: () => number;
  backgroundCheckMs?: number;
}

export interface SwUpdateController {
  handle: WebUpdateHandle;
  dispose(): void;
}

export function attachSwUpdate(reg: SwRegistrationLike, env: SwUpdateEnv): SwUpdateController {
  const { sw, doc } = env;
  const reload = env.reload ?? (() => location.reload());
  const now = env.now ?? Date.now;
  const backgroundCheckMs = env.backgroundCheckMs ?? BACKGROUND_UPDATE_MS;
  const dispatch = env.dispatch ?? ((handle: WebUpdateHandle) => {
    if (typeof window !== "undefined" && typeof CustomEvent !== "undefined") {
      window.dispatchEvent(new CustomEvent(WEB_UPDATE_EVENT, { detail: handle }));
    }
  });

  let ready = false;
  let applying = false;
  let reloading = false;
  let controllerChangedAfterReady = false;
  let lastNotifiedWorker: SwWorkerLike | null = null;
  const watched = new WeakSet<SwWorkerLike>();
  const watchedWaiting = new WeakSet<SwWorkerLike>();
  const cleanups: (() => void)[] = [];

  const triggerReload = () => {
    if (reloading) return;
    reloading = true;
    reload();
  };

  const watchWaiting = (worker: SwWorkerLike | null) => {
    if (!worker || watchedWaiting.has(worker)) return;
    watchedWaiting.add(worker);
    const onStateChange = () => {
      if (worker.state === "redundant") {
        applying = false;
        worker.removeEventListener?.("statechange", onStateChange);
      } else if (worker.state === "activated") {
        worker.removeEventListener?.("statechange", onStateChange);
      }
    };
    worker.addEventListener("statechange", onStateChange);
    cleanups.push(() => worker.removeEventListener?.("statechange", onStateChange));
  };

  const apply = () => {
    if (reloading) return;
    const waiting = reg.waiting;
    if (waiting && waiting.state !== "redundant") {
      if (applying) return;
      applying = true;
      watchWaiting(waiting);
      try {
        waiting.postMessage({ type: "SKIP_WAITING" });
      } catch {
        applying = false;
      }
      return;
    }
    // Waiting worker was evicted or already activated (e.g. by another tab): clear applying and reload cleanly.
    applying = false;
    if (controllerChangedAfterReady || ready) {
      triggerReload();
    }
  };

  const handle: WebUpdateHandle = {
    get ready() {
      return ready;
    },
    apply,
  };

  const notifyReady = (worker: SwWorkerLike | null) => {
    if (!worker || !sw.controller) return;
    if (lastNotifiedWorker === worker && ready) return;
    lastNotifiedWorker = worker;
    applying = false;
    controllerChangedAfterReady = false;
    ready = true;
    watchWaiting(worker);
    dispatch(handle);
  };

  const watchInstalling = (worker: SwWorkerLike | null) => {
    if (!worker || watched.has(worker)) return;
    watched.add(worker);
    if (worker.state === "installed") {
      notifyReady(reg.waiting ?? worker);
      return;
    }
    const onStateChange = () => {
      if (worker.state === "installed") {
        notifyReady(reg.waiting ?? worker);
        worker.removeEventListener?.("statechange", onStateChange);
      } else if (worker.state === "redundant") {
        applying = false;
        worker.removeEventListener?.("statechange", onStateChange);
      } else if (worker.state === "activated") {
        worker.removeEventListener?.("statechange", onStateChange);
      }
    };
    worker.addEventListener("statechange", onStateChange);
    cleanups.push(() => worker.removeEventListener?.("statechange", onStateChange));
  };

  const onUpdateFound = () => {
    watchInstalling(reg.installing);
  };

  const onControllerChange = () => {
    if (applying) {
      triggerReload();
      return;
    }
    if (ready) {
      controllerChangedAfterReady = true;
    }
  };

  reg.addEventListener("updatefound", onUpdateFound);
  sw.addEventListener("controllerchange", onControllerChange);

  let hiddenAt: number | null = doc?.visibilityState === "hidden" ? now() : null;
  let lastCheckedAt = now();
  const onVisibilityChange = () => {
    if (!doc) return;
    if (doc.visibilityState === "hidden") {
      hiddenAt = now();
      return;
    }
    if (doc.visibilityState === "visible" && hiddenAt !== null) {
      const current = now();
      const awayMs = current - hiddenAt;
      hiddenAt = null;
      if (awayMs >= backgroundCheckMs && current - lastCheckedAt >= backgroundCheckMs) {
        lastCheckedAt = current;
        try {
          Promise.resolve(reg.update()).catch(() => {});
        } catch {
          // Ignore synchronous update errors when registration is invalidated.
        }
      }
    }
  };
  doc?.addEventListener("visibilitychange", onVisibilityChange);

  // Pick up a worker that already finished installing or started installing before listeners attached.
  if (reg.waiting) notifyReady(reg.waiting);
  if (reg.installing) watchInstalling(reg.installing);

  const dispose = () => {
    reg.removeEventListener?.("updatefound", onUpdateFound);
    sw.removeEventListener?.("controllerchange", onControllerChange);
    doc?.removeEventListener?.("visibilitychange", onVisibilityChange);
    for (const cleanup of cleanups) cleanup();
    cleanups.length = 0;
  };

  return { handle, dispose };
}
