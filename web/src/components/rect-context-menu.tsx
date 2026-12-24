// Traditional rectangular desktop context menu rendered for right-clicks across the app.
// Supports icons, shortcut hints, nested flyout submenus, keyboard navigation, and viewport clamping.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ChevronRight } from "lucide-react";
import type { RadialMenuItem } from "@/components/context-menu-types";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";

interface Props {
  open: boolean;
  x: number;
  y: number;
  items: RadialMenuItem[];
  onClose(): void;
}

export function RectContextMenu({ open, x, y, items, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const subRef = useRef<HTMLDivElement>(null);
  const presence = usePresence(open, EXIT_MS.pop);
  const shown = useRetainedValue(open ? { x, y, items } : null, presence.mounted);
  const [at, setAt] = useState({ left: x, top: y, origin: "top left" });
  const [openSub, setOpenSub] = useState<{ id: string; items: RadialMenuItem[]; top: number; left: number; flipLeft: boolean } | null>(null);

  useEffect(() => {
    if (!open) setOpenSub(null);
  }, [open, x, y]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!open || !el || !shown) return;
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const flipX = shown.x + w + 10 > vw;
    const flipY = shown.y + h + 10 > vh;
    setAt({
      left: flipX ? Math.max(8, shown.x - w) : Math.max(8, shown.x),
      top: flipY ? Math.max(8, shown.y - h) : Math.max(8, shown.y),
      origin: `${flipY ? "bottom" : "top"} ${flipX ? "right" : "left"}`,
    });
    el.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
  }, [open, shown?.x, shown?.y, shown?.items.length]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!ref.current?.contains(target) && !subRef.current?.contains(target)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (openSub) setOpenSub(null);
        else onClose();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const container = openSub && subRef.current?.contains(document.activeElement) ? subRef.current : ref.current;
        if (!container) return;
        const buttons = [...container.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)')];
        if (!buttons.length) return;
        e.preventDefault();
        const cur = buttons.indexOf(document.activeElement as HTMLElement);
        const next = cur < 0 ? 0 : (cur + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
        buttons[next]?.focus({ preventScroll: true });
      }
    };
    const away = () => onClose();
    addEventListener("pointerdown", onDown, true);
    addEventListener("keydown", onKey, true);
    addEventListener("scroll", away, true);
    addEventListener("resize", away);
    addEventListener("blur", away);
    return () => {
      removeEventListener("pointerdown", onDown, true);
      removeEventListener("keydown", onKey, true);
      removeEventListener("scroll", away, true);
      removeEventListener("resize", away);
      removeEventListener("blur", away);
    };
  }, [open, openSub, onClose]);

  if (!presence.mounted || !shown) return null;

  const openSubmenuFor = (item: RadialMenuItem, rowEl: HTMLElement) => {
    if (!item.children?.length) {
      setOpenSub(null);
      return;
    }
    const r = rowEl.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const estW = 224;
    const estH = Math.min(360, item.children.length * 34 + 14);
    const flipLeft = r.right + estW + 10 > vw;
    const left = flipLeft ? Math.max(8, r.left - estW - 4) : r.right + 4;
    const top = Math.max(8, Math.min(r.top - 6, vh - estH - 8));
    setOpenSub({ id: item.id, items: item.children, top, left, flipLeft });
  };

  const renderItem = (item: RadialMenuItem, isSub = false) => {
    const Icon = item.icon;
    const hasKids = Boolean(item.children?.length);
    const active = !isSub && openSub?.id === item.id;
    return (
      <button
        key={item.id}
        type="button"
        role="menuitem"
        aria-haspopup={hasKids ? "menu" : undefined}
        aria-expanded={hasKids ? active : undefined}
        disabled={item.disabled}
        onMouseEnter={(e) => {
          if (!isSub) {
            if (hasKids) openSubmenuFor(item, e.currentTarget);
            else setOpenSub(null);
          }
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (hasKids) {
            openSubmenuFor(item, e.currentTarget);
            return;
          }
          onClose();
          item.onSelect?.();
        }}
        className={`flex w-full cursor-default items-center gap-2.5 rounded-[9px] px-2.5 py-1.5 text-left text-[13.5px] leading-[1.3] outline-hidden select-none transition-colors ${
          item.danger
            ? "text-destructive hover:bg-destructive/12 focus:bg-destructive/12"
            : active
              ? "bg-foreground/[0.1] text-foreground"
              : "text-popover-foreground hover:bg-foreground/[0.09] focus:bg-foreground/[0.09]"
        } disabled:pointer-events-none disabled:opacity-45`}
      >
        <span className={`flex size-4 shrink-0 items-center justify-center ${item.danger ? "text-destructive" : "text-muted-foreground"}`}>
          <Icon className="size-[15px]" strokeWidth={1.85} />
        </span>
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        {item.hint && !hasKids && (
          <span className="ml-3 shrink-0 text-[11.5px] tracking-wide text-muted-foreground">{item.hint}</span>
        )}
        {hasKids && <ChevronRight size={14} className="ml-2 shrink-0 text-muted-foreground" />}
      </button>
    );
  };

  return createPortal(
    <>
      <div
        ref={ref}
        role="menu"
        data-point-menu
        data-app-context-menu
        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUpCapture={(e) => { if (e.button === 2) e.preventDefault(); }}
        className="point-menu et-glass-popover fixed z-[75] min-w-[216px] max-w-[276px] max-h-[calc(100dvh-16px)] overflow-y-auto [scrollbar-width:none] rounded-[14px] p-1.5 text-popover-foreground"
        style={{ left: at.left, top: at.top, transformOrigin: at.origin, "--pm-origin": at.origin } as CSSProperties}
        {...presence.props}
      >
        {shown.items.map((item, idx) => {
          const prev = idx > 0 ? shown.items[idx - 1] : null;
          const needsSep = Boolean(
            prev &&
              ((item.danger && !prev.danger) ||
                (item.id === "more" && prev.id !== "more") ||
                (item.id === "reload" && prev.id === "forward")),
          );
          return (
            <div key={item.id}>
              {needsSep && <div role="separator" className="mx-1.5 my-1 h-px bg-[var(--et-hairline)]" />}
              {renderItem(item, false)}
            </div>
          );
        })}
      </div>
      {openSub && (
        <div
          ref={subRef}
          role="menu"
          data-point-menu
          data-app-context-submenu
          onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUpCapture={(e) => { if (e.button === 2) e.preventDefault(); }}
          className="point-menu et-glass-popover fixed z-[76] min-w-[208px] max-w-[268px] max-h-[calc(100dvh-16px)] overflow-y-auto [scrollbar-width:none] rounded-[14px] p-1.5 text-popover-foreground"
          style={{
            left: openSub.left,
            top: openSub.top,
            transformOrigin: openSub.flipLeft ? "top right" : "top left",
            "--pm-origin": openSub.flipLeft ? "top right" : "top left",
          } as CSSProperties}
        >
          {openSub.items.map((child) => renderItem(child, true))}
        </div>
      )}
    </>,
    document.body,
  );
}
