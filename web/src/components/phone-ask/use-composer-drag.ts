import { useEffect } from "react";
import type { ComposerEditorHandle } from "@/components/agent/composer-editor";
import { haptic } from "@/lib/haptics";
import type { Attachment } from "@/lib/agent";
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { VoiceState } from "@/lib/use-dictation";

interface ComposerDragInput {
  text: string;
  atts: (Attachment | { uploading: string; key: string; })[];
  focused: boolean;
  setFocused: Dispatch<SetStateAction<boolean>>;
  composerOverride: "open" | "closed" | null;
  setComposerOverride: Dispatch<SetStateAction<"open" | "closed" | null>>;
  editorRef: RefObject<ComposerEditorHandle | null>;
  composerRef: RefObject<HTMLDivElement | null>;
  composerDrag: RefObject<{ x: number; y: number; active: boolean; dir: "up" | "down" | null; fired: boolean; dragY: number; raf: number; } | null>;
  pullRafRef: RefObject<number>;
  voiceState: VoiceState;
}

export function useComposerDrag({ text, atts, focused, setFocused, composerOverride, setComposerOverride, editorRef, composerRef, composerDrag, pullRafRef, voiceState }: ComposerDragInput) {
  // Keep the 2-row composer open at rest so the real active model pill stays visible and 1-tap reachable; fold during voice dictation or explicit swipe-down.
  const expanded =
    voiceState === "idle" &&
    (composerOverride !== "closed" || focused || text.length > 0 || atts.length > 0);

  const clearComposerDragDom = () => {
    const el = composerRef.current;
    if (!el) return;
    el.style.transform = "";
    el.style.transition = "";
  };

  const onComposerTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t) return;
    if (composerDrag.current?.raf) cancelAnimationFrame(composerDrag.current.raf);
    composerDrag.current = { x: t.clientX, y: t.clientY, active: false, dir: null, fired: false, dragY: 0, raf: 0 };
  };

  const onComposerTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const d = composerDrag.current;
    const t = e.touches[0];
    if (!d || !t || d.fired) return;
    const dx = t.clientX - d.x;
    const dy = t.clientY - d.y;
    if (!d.active) {
      if (Math.abs(dy) < 10 || Math.abs(dy) <= Math.abs(dx) * 1.15) return;
      if (dy < 0 && !expanded) {
        d.active = true;
        d.dir = "up";
      } else if (dy > 0 && expanded) {
        // Don't hijack scrolling inside a multi-line live Markdown composer.
        const sc = editorRef.current?.getScrollElement();
        if (sc && sc.scrollTop > 2) return;
        d.active = true;
        d.dir = "down";
      } else {
        return;
      }
    }
    if (d.dir === "up") {
      d.dragY = Math.max(-12, dy * 0.28);
      if (dy <= -24) {
        d.fired = true;
        if (d.raf) {
          cancelAnimationFrame(d.raf);
          d.raf = 0;
        }
        clearComposerDragDom();
        haptic("medium");
        setComposerOverride("open");
        return;
      }
    } else if (d.dir === "down") {
      d.dragY = Math.min(14, dy * 0.28);
      if (dy >= 24) {
        d.fired = true;
        if (d.raf) {
          cancelAnimationFrame(d.raf);
          d.raf = 0;
        }
        clearComposerDragDom();
        haptic("soft");
        setComposerOverride("closed");
        setFocused(false);
        editorRef.current?.blur();
        return;
      }
    }
    if (!d.raf) {
      d.raf = requestAnimationFrame(() => {
        d.raf = 0;
        if (composerDrag.current !== d || d.fired) return;
        const el = composerRef.current;
        if (!el) return;
        el.style.transition = "border-radius 360ms cubic-bezier(0.22, 1, 0.36, 1), padding 360ms cubic-bezier(0.22, 1, 0.36, 1)";
        el.style.transform = `translate3d(0, ${d.dragY.toFixed(1)}px, 0)`;
      });
    }
  };

  // Lock page rubber-band / scroll on iOS WKWebView & Safari while dragging inside the composer,
  // without cancelling tiny (<8 px) touchmove jitters during button taps (which would suppress iOS click).
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    const onMove = (e: TouchEvent) => {
      const d = composerDrag.current;
      const touch = e.touches[0];
      const moved = !!d && !!touch && Math.hypot(touch.clientX - d.x, touch.clientY - d.y) >= 8;
      if (!d?.active && !moved) return;
      const sc = editorRef.current?.getScrollElement() ?? null;
      const scScrollable = !!sc && sc.scrollHeight > sc.clientHeight + 2 && sc.contains(e.target as Node);
      if (!scScrollable || d?.active) {
        if (e.cancelable) e.preventDefault();
      }
    };
    el.addEventListener("touchmove", onMove, { passive: false });
    return () => {
      el.removeEventListener("touchmove", onMove);
      if (composerDrag.current?.raf) cancelAnimationFrame(composerDrag.current.raf);
      if (pullRafRef.current) cancelAnimationFrame(pullRafRef.current);
    };
  }, []);

  const onComposerTouchEnd = () => {
    const d = composerDrag.current;
    if (d?.raf) cancelAnimationFrame(d.raf);
    composerDrag.current = null;
    clearComposerDragDom();
    // Focus directly inside synchronous touchend so iOS opens the native keyboard on swipe-up!
    if (d?.dir === "up" && d.fired) {
      setFocused(true);
      editorRef.current?.focus();
    }
  };
  return { expanded, onComposerTouchStart, onComposerTouchMove, onComposerTouchEnd };
}
