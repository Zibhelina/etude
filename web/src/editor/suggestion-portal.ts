import type { Editor } from "@tiptap/core";
import type { PluginKey } from "@tiptap/pm/state";
import { exitSuggestion } from "@tiptap/suggestion";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { EXIT_MS, prefersReducedMotion } from "@/lib/motion-presence";
import { addBeforeNavigate } from "@/lib/router";

export interface SuggestionPortal {
  readonly host: HTMLDivElement | null;
  mount(node: ReactNode, onHost?: (host: HTMLDivElement) => void): HTMLDivElement;
  update(node: ReactNode, onHost?: (host: HTMLDivElement) => void): void;
  close(): void;
}

// The menu lives on document.body, outside its editor's hide/unmount boundary.
function watchOwner(editor: Editor, host: HTMLElement, dismiss: () => void) {
  const dom = editor.view.dom;
  const check = () => {
    if (
      !dom.isConnected ||
      dom.closest(".is-backgrounded, [hidden], [inert], [aria-hidden=true]") ||
      dom.checkVisibility?.({ visibilityProperty: true }) === false
    ) dismiss();
  };
  const focusOut = ({ relatedTarget }: FocusEvent) => {
    if (relatedTarget instanceof Node && (dom.contains(relatedTarget) || host.contains(relatedTarget))) return;
    dismiss();
  };
  const offRoute = addBeforeNavigate((to, from) => {
    if (new URL(to, location.origin).pathname !== new URL(from, location.origin).pathname) dismiss();
  });
  const observer = new MutationObserver(check);
  // Watch the ancestor chain, not keystrokes and mutations throughout the document.
  for (let el: HTMLElement | null = dom; el; el = el.parentElement) {
    observer.observe(el, {
      attributeFilter: ["class", "style", "hidden", "inert", "aria-hidden"],
      childList: el !== dom,
    });
  }
  dom.addEventListener("focusout", focusOut);
  host.addEventListener("focusout", focusOut);
  host.addEventListener("dismiss-suggestion", dismiss);
  editor.on("unmount", dismiss);
  // Do not dispatch a second transaction from inside the initial plugin update.
  queueMicrotask(check);
  return () => {
    offRoute();
    observer.disconnect();
    dom.removeEventListener("focusout", focusOut);
    host.removeEventListener("focusout", focusOut);
    host.removeEventListener("dismiss-suggestion", dismiss);
    editor.off("unmount", dismiss);
  };
}

export function createSuggestionPortal(editor: Editor, pluginKey: PluginKey): SuggestionPortal {
  let active: { host: HTMLDivElement; root: Root; close(): void } | null = null;

  return {
    get host() {
      return active?.host ?? null;
    },
    mount(node, onHost) {
      active?.close();
      const host = document.createElement("div");
      host.className = "note-slash-host";
      // Modal dialogs (e.g. database row peek) attach react-remove-scroll on document,
      // which calls preventDefault() on wheel/touchmove outside Dialog.Content.
      // Keep native trackpad/wheel/touch scrolling working inside the portalled menu.
      const allowScroll = (e: Event) => {
        if (e instanceof WheelEvent && e.ctrlKey) return;
        e.stopPropagation();
      };
      host.addEventListener("wheel", allowScroll);
      host.addEventListener("touchmove", allowScroll);
      document.body.appendChild(host);
      const root = createRoot(host);
      let timer: ReturnType<typeof setTimeout> | undefined;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        stopWatching();
        clearTimeout(timer);
        host.removeEventListener("wheel", allowScroll);
        host.removeEventListener("touchmove", allowScroll);
        host.removeEventListener("animationend", onEnd);
        host.remove();
        setTimeout(() => root.unmount(), 0);
      };
      const onEnd = (e: AnimationEvent) => {
        if (e.target === host || (e.target instanceof HTMLElement && e.target.classList.contains("note-slash"))) finish();
      };

      // Keep watching through the exit animation. Changing rooms must remove
      // even a fading host immediately, without dismissing a newer suggestion.
      const stopWatching = watchOwner(editor, host, () => {
        finish();
        if (active?.host !== host) return;
        active = null;
        if (!editor.isDestroyed) exitSuggestion(editor.view, pluginKey);
      });
      const close = () => {
        active = null;
        if (prefersReducedMotion()) return finish();
        host.setAttribute("data-closing", "");
        host.setAttribute("aria-hidden", "true");
        host.inert = true;
        host.addEventListener("animationend", onEnd);
        timer = setTimeout(finish, EXIT_MS.pop + 32);
      };
      active = { host, root, close };
      root.render(node);
      onHost?.(host);
      return host;
    },
    update(node, onHost) {
      if (!active) return;
      active.root.render(node);
      onHost?.(active.host);
    },
    close() {
      active?.close();
    },
  };
}
