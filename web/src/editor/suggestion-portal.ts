import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { EXIT_MS, prefersReducedMotion } from "@/lib/motion-presence";

export interface SuggestionPortal {
  readonly host: HTMLDivElement | null;
  mount(node: ReactNode, onHost?: (host: HTMLDivElement) => void): HTMLDivElement;
  update(node: ReactNode, onHost?: (host: HTMLDivElement) => void): void;
  close(): void;
}

/**
 * Manages an imperative React portal host for TipTap `Suggestion` plugins (`/` and `[[` menus)
 * with graceful CSS exit animations and collision-free rapid re-triggering.
 */
export function createSuggestionPortal(hostClassName = "note-slash-host"): SuggestionPortal {
  let host: HTMLDivElement | null = null;
  let root: Root | null = null;

  const close = () => {
    const oldHost = host;
    const oldRoot = root;
    host = null;
    root = null;
    if (!oldHost && !oldRoot) return;

    const finalize = () => {
      oldHost?.remove();
      if (oldRoot) setTimeout(() => oldRoot.unmount(), 0);
    };

    if (!oldHost || prefersReducedMotion()) {
      finalize();
      return;
    }

    oldHost.setAttribute("data-closing", "");
    oldHost.setAttribute("aria-hidden", "true");
    oldHost.inert = true;

    let done = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const finish = () => {
      if (done) return;
      done = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      oldHost.removeEventListener("animationend", onEnd);
      finalize();
    };

    const onEnd = (e: AnimationEvent) => {
      if (
        e.target === oldHost ||
        (e.target instanceof HTMLElement && e.target.classList.contains("note-slash"))
      ) {
        finish();
      }
    };

    oldHost.addEventListener("animationend", onEnd);
    timer = setTimeout(finish, EXIT_MS.pop + 32);
  };

  return {
    get host() {
      return host;
    },
    mount(node, onHost) {
      if (host || root) close();
      const nextHost = document.createElement("div");
      nextHost.className = hostClassName;
      document.body.appendChild(nextHost);
      const nextRoot = createRoot(nextHost);
      host = nextHost;
      root = nextRoot;
      nextRoot.render(node);
      onHost?.(nextHost);
      return nextHost;
    },
    update(node, onHost) {
      if (!host || !root) return;
      root.render(node);
      onHost?.(host);
    },
    close,
  };
}
