import { useCallback, useMemo, useState, type ReactNode, type RefObject } from "react";

// Keep the rows themselves in normal flow: the browser owns zoom, theme density,
// Find and tab order, and a drag can still hit-test every row before it scrolls in.
function observeRows() {
  const listeners = new Map<Element, (near: boolean) => void>();
  let observer: IntersectionObserver | undefined;
  return (row: HTMLElement, update: (near: boolean) => void) => {
    if (!observer) {
      // The viewport's rootMargin alone won't overscan inside a scrolling pane.
      let root = row.parentElement;
      while (root && (root === document.body || root === document.documentElement || !/^(auto|scroll)$/.test(getComputedStyle(root).overflowY))) {
        root = root.parentElement;
      }
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries) listeners.get(entry.target)?.(entry.isIntersecting);
      }, { root, rootMargin: "480px 0px" });
    }
    listeners.set(row, update);
    observer.observe(row);
    return () => {
      listeners.delete(row);
      observer?.unobserve(row);
      if (!listeners.size) {
        observer?.disconnect();
        observer = undefined;
      }
    };
  };
}

export function useDeckWindow(count: number) {
  const enabled = count > 40 && typeof IntersectionObserver !== "undefined";
  return useMemo(() => enabled ? observeRows() : null, [enabled]);
}

// Local state keeps scrolling from rerendering the rest of the list or the session panel.
export function WindowedDeck({ name, rows, observe, index, children }: {
  name: string;
  rows: RefObject<Map<string, HTMLDivElement>>;
  observe: ReturnType<typeof useDeckWindow>;
  index: number;
  children(near: boolean, ref: React.RefCallback<HTMLDivElement>): ReactNode;
}) {
  const [near, setNear] = useState(index < 20);
  const ref = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const map = rows.current;
    map.set(name, el);
    const stop = observe?.(el, setNear);
    return () => {
      stop?.();
      map.delete(name);
    };
  }, [name, rows, observe]);
  return children(!observe || near, ref);
}
