import { useImperativeHandle, useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

export type DragGhostHandle = { move(top: number): void };

/** The pill under the pointer while a sidebar row is dragged. It moves by itself, so a frame never re-renders the sidebar. */
export function SidebarDragGhost({ ref, left, top, width, kind, children }: {
  ref: Ref<DragGhostHandle>;
  left: number;
  /** Where it starts; `move` takes over from there. */
  top: number;
  width: number;
  kind: "route" | "label" | "spacer";
  children: ReactNode;
}) {
  const el = useRef<HTMLDivElement>(null);
  const start = useRef(top);
  const place = (y: number) => {
    if (el.current) el.current.style.transform = `translate3d(0, ${Math.round(y)}px, 0)`;
  };
  useImperativeHandle(ref, () => ({ move: place }), []);
  useLayoutEffect(() => place(start.current), []);
  return createPortal(
    <div
      ref={el}
      aria-hidden
      style={{ left, top: 0, width }}
      className={cn(
        "pointer-events-none fixed z-[90] flex items-center rounded-[8px] bg-sidebar-accent/95 text-foreground shadow-lg ring-1 ring-border/75 backdrop-blur-sm",
        kind === "route" && "size-9 justify-center",
        kind === "label" && "h-8 px-4 shell-group-label text-foreground!",
        kind === "spacer" && "h-7 justify-center px-3 text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase",
      )}
    >
      {children}
    </div>,
    document.body,
  );
}
