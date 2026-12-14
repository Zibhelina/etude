import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CornerDownRight } from "lucide-react";
import { extractRangeText } from "@/lib/selection-text";
import { cn } from "@/lib/utils";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";

/** Floating "Reply" pill over selected text in a chat reply: captures clean text (preserving KaTeX as $...$) and
 *  attaches it as a quoted excerpt in the composer so the user can immediately write their follow-up query. */
export function SelectionReplyPill({
  logRef,
  scrollerRef,
  onReply,
}: {
  logRef: React.RefObject<HTMLDivElement | null>;
  scrollerRef: React.RefObject<HTMLDivElement | null>;
  onReply(text: string): void;
}) {
  const [pop, setPop] = useState<{ x: number; y: number; flip: boolean; text: string } | null>(null);
  const replyRef = useRef(onReply);
  replyRef.current = onReply;

  useEffect(() => {
    let raf = 0;
    let dragging = false;
    const hide = () => setPop(null);
    const insideAllowed = (node: Node | null, log: HTMLElement): boolean => {
      if (!node || !log.contains(node)) return false;
      const el = node instanceof Element ? node : node.parentElement;
      if (!el) return false;
      if (el.closest("input, textarea, button, [contenteditable='true']")) return false;
      return !!el.closest("[data-agent-reply], [data-agent-user]");
    };
    const compute = () => {
      raf = 0;
      if (dragging) return hide();
      const log = logRef.current;
      if (!log || !log.isConnected) return hide();
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return hide();
      if (!insideAllowed(sel.anchorNode, log) || !insideAllowed(sel.focusNode, log)) return hide();
      const range = sel.getRangeAt(0);
      const text = extractRangeText(range);
      if (!text) return hide();
      const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      const box = rects[0] ?? range.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) return hide();
      // Keep the pill within the visible scroll box vertically.
      const scRect = scrollerRef.current?.getBoundingClientRect();
      if (scRect && (box.bottom < scRect.top || box.top > scRect.bottom)) return hide();
      const midX = Math.max(52, Math.min(window.innerWidth - 52, box.left + box.width / 2));
      const flip = box.top < 52;
      const y = flip ? box.bottom + 8 : box.top - 8;
      setPop({ x: Math.round(midX), y: Math.round(y), flip, text });
    };
    const schedule = () => {
      if (dragging) return;
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(compute);
    };
    const onSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) hide();
      else if (!dragging) schedule();
    };
    const onPointerDown = (e: Event) => {
      if ((e.target as Element | null)?.closest?.("[data-agent-sel-reply]")) return;
      dragging = true;
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      hide();
    };
    const onPointerUp = () => {
      if (!dragging) return;
      dragging = false;
      schedule();
    };
    const onBlur = () => {
      dragging = false;
      hide();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };
    const sc = scrollerRef.current;
    window.addEventListener("mouseup", onPointerUp);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    window.addEventListener("blur", onBlur);
    document.addEventListener("keyup", schedule);
    document.addEventListener("selectionchange", onSelectionChange);
    document.addEventListener("mousedown", onPointerDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    sc?.addEventListener("scroll", hide, { passive: true });
    window.addEventListener("resize", hide, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("mouseup", onPointerUp);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("keyup", schedule);
      document.removeEventListener("selectionchange", onSelectionChange);
      document.removeEventListener("mousedown", onPointerDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      sc?.removeEventListener("scroll", hide);
      window.removeEventListener("resize", hide);
    };
  }, [logRef, scrollerRef]);

  const selPresence = usePresence(Boolean(pop), EXIT_MS.pop);
  const shownPop = useRetainedValue(pop, selPresence.mounted);

  if (!selPresence.mounted || !shownPop) return null;
  return createPortal(
    <div
      data-agent-sel-reply
      className={cn("achat-sel-reply", shownPop.flip && "is-below")}
      style={{ left: shownPop.x, top: shownPop.y }}
      onMouseDown={(e) => e.preventDefault()}
      {...selPresence.props}
    >
      <button
        type="button"
        className="achat-sel-reply-btn"
        onClick={() => {
          const picked = shownPop.text;
          setPop(null);
          window.getSelection()?.removeAllRanges();
          replyRef.current(picked);
        }}
      >
        <CornerDownRight className="size-3.5 shrink-0" strokeWidth={2} />
        <span>Reply</span>
      </button>
    </div>,
    document.body,
  );
}
