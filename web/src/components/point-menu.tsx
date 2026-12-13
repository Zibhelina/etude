// A small menu that opens where the pointer is (a right-click), for places that aren't one Radix trigger:
// Minimi in the corner, and the empty page behind everything. Same look as the app's context menus.
// Closes on Esc, a click outside, scrolling, a resize or losing focus.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";

export type PointMenuItem =
  | { label: string; onSelect(): void; hint?: string; disabled?: boolean }
  | { kind: "custom"; key: string; render(): ReactNode }
  | "sep";

export function PointMenu({ open = true, x, y, items, onClose }: { open?: boolean; x: number; y: number; items: PointMenuItem[]; onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const presence = usePresence(open, EXIT_MS.pop);
  const shown = useRetainedValue(open ? { x, y, items } : null, presence.mounted);
  const [at, setAt] = useState({ left: x, top: y, origin: "top left" });
  // Keep it inside the window: flip left/up when it would run off the edge.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!open || !el || !shown) return;
    const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    const w = el.offsetWidth, h = el.offsetHeight;
    const flipX = shown.x + w + 8 > vw;
    const flipY = shown.y + h + 8 > vh;
    setAt({
      left: flipX ? Math.max(8, shown.x - w) : shown.x,
      top: flipY ? Math.max(8, shown.y - h) : shown.y,
      origin: `${flipY ? "bottom" : "top"} ${flipX ? "right" : "left"}`,
    });
    el.querySelector<HTMLElement>("[role=slider][tabindex]:not([data-disabled]), [role=menuitem]:not(:disabled)")?.focus({ preventScroll: true });
  }, [open, shown?.x, shown?.y]);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    const away = () => onClose();
    addEventListener("pointerdown", down, true);
    addEventListener("keydown", key, true);
    addEventListener("scroll", away, true);
    addEventListener("resize", away);
    addEventListener("blur", away);
    return () => {
      removeEventListener("pointerdown", down, true);
      removeEventListener("keydown", key, true);
      removeEventListener("scroll", away, true);
      removeEventListener("resize", away);
      removeEventListener("blur", away);
    };
  }, [open, onClose]);
  if (!presence.mounted || !shown) return null;
  // Portalled to the body: a transformed parent (Minimi is scaled on iPad) would move a fixed box.
  return createPortal(
    <div
      ref={ref}
      role="menu"
      data-point-menu
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      // React events bubble through portals; keep presses here from reaching Minimi (who'd start a drag).
      onPointerDown={(e) => e.stopPropagation()}
      className="point-menu et-glass-popover fixed z-[70] min-w-[10rem] rounded-[16px] p-1.5 text-popover-foreground"
      style={{ left: at.left, top: at.top, transformOrigin: at.origin, "--pm-origin": at.origin } as CSSProperties}
      {...presence.props}
    >
      {shown.items.map((it, i) =>
        it === "sep" ? (
          <div key={`sep${i}`} role="separator" className="mx-1.5 my-1 h-px bg-[var(--et-hairline)]" />
        ) : "kind" in it ? (
          <div key={it.key}>{it.render()}</div>
        ) : (
          <button
            key={it.label}
            type="button"
            role="menuitem"
            disabled={it.disabled}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
              it.onSelect();
            }}
            className="flex w-full cursor-default items-center gap-6 rounded-[10px] px-2.5 py-1.5 text-left text-sm outline-hidden select-none transition-colors hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground disabled:pointer-events-none disabled:opacity-45"
          >
            {it.label}
            {it.hint && <span className="ml-auto text-xs tracking-wide text-muted-foreground">{it.hint}</span>}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}
