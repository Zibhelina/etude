import { useEffect, useRef } from "react";

// Long presses use the same drop handlers as mouse drags. A swipe before the hold scrolls normally.
export function useTouchDrag() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current!;
    let cleanup = () => {};
    function start(event: TouchEvent) {
      cleanup();
      if (event.touches.length !== 1 || !(event.target instanceof Element)) return;
      const el = event.target.closest<HTMLElement>('[draggable="true"]');
      if (
        !el ||
        el.closest(".db-root") !== root ||
        !el.matches("[data-card], [data-event], .db-gutter span, .db-head [role=columnheader], .db-tray button")
      )
        return;
      const { clientX: x0, clientY: y0 } = event.touches[0];
      let x = x0,
        y = y0,
        ghost: HTMLDivElement | undefined,
        target: Element | null = null,
        raf = 0;
      const transfer = new DataTransfer();
      const fire = (node: Element, type: string) =>
        node.dispatchEvent(
          new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: transfer })
        );
      const stop = (e: Event) => {
        if (ghost) e.preventDefault();
      };
      function resolveTarget() {
        const hit = document.elementFromPoint(x, y);
        const next = hit?.closest(".db-root") === root ? hit : null;
        if (target && target !== next) fire(target, "dragleave");
        target = next;
        if (target) fire(target, "dragover");
      }
      function track() {
        if (!ghost) return;
        ghost.style.transform = "translate3d(" + x + "px," + y + "px,0)";
        resolveTarget();
        const scroll = el!.closest(".db-table-scroll,.db-board-scroll,.db-calendar");
        if (scroll) {
          const rect = scroll.getBoundingClientRect();
          scroll.scrollLeft += x > rect.right - 36 ? 9 : x < rect.left + 36 ? -9 : 0;
        }
        const work = root.querySelector<HTMLElement>(".db-work");
        if (work) {
          const rect = work.getBoundingClientRect();
          work.scrollTop += y > rect.bottom - 42 ? 8 : y < rect.top + 42 ? -8 : 0;
        }
        raf = requestAnimationFrame(track);
      }
      const timer = window.setTimeout(() => {
        if (!fire(el, "dragstart") || !transfer.types.length) return;
        ghost = document.createElement("div");
        ghost.className = "db-drag db-ui";
        ghost.textContent = el.getAttribute("aria-label") ?? el.textContent?.slice(0, 64) ?? "";
        document.body.append(ghost);
        track();
      }, 270);
      function move(e: TouchEvent) {
        if (e.touches.length !== 1) return cleanup();
        x = e.touches[0].clientX;
        y = e.touches[0].clientY;
        if (!ghost && Math.hypot(x - x0, y - y0) > 8) return cleanup();
        stop(e);
      }
      function end(e: TouchEvent) {
        stop(e);
        if (ghost) {
          const release = e.changedTouches[0];
          if (release) ({ clientX: x, clientY: y } = release);
          resolveTarget();
          if (target) fire(target, "drop");
        }
        cleanup();
      }
      cleanup = () => {
        window.clearTimeout(timer);
        cancelAnimationFrame(raf);
        if (ghost) {
          if (target) fire(target, "dragleave");
          fire(el, "dragend");
          ghost.remove();
        }
        window.removeEventListener("touchmove", move);
        window.removeEventListener("touchend", end);
        window.removeEventListener("touchcancel", cleanup);
        window.removeEventListener("contextmenu", stop);
        cleanup = () => {};
      };
      window.addEventListener("touchmove", move, { passive: false });
      window.addEventListener("touchend", end, { passive: false });
      window.addEventListener("touchcancel", cleanup);
      window.addEventListener("contextmenu", stop);
    }
    root.addEventListener("touchstart", start, { passive: true });
    return () => {
      cleanup();
      root.removeEventListener("touchstart", start);
    };
  }, []);
  return ref;
}
