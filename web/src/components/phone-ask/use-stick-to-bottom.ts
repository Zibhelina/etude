import { useEffect, useLayoutEffect } from "react";
import type { RefObject } from "react";
import type { Conversation, Message } from "@/lib/agent";

interface StickToBottomInput {
  conv: (Conversation & { messages: Message[]; }) | null;
  convLoading: boolean;
  scroller: RefObject<HTMLDivElement | null>;
  stick: RefObject<boolean>;
  logRef: RefObject<HTMLDivElement | null>;
  settlingUntilRef: RefObject<number>;
}

export function useStickToBottom({ conv, convLoading, scroller, stick, logRef, settlingUntilRef }: StickToBottomInput) {
  // Keep chat reliably pinned to the bottom when switching conversations, loading media/KaTeX,
  // or shrinking for the iOS keyboard (preventing skeleton height clamping from stranding scrollTop at 0).
  useLayoutEffect(() => {
    if (convLoading) {
      stick.current = true;
      settlingUntilRef.current = performance.now() + 1200;
      return;
    }
    const el = scroller.current;
    if (!el) return;
    stick.current = true;
    settlingUntilRef.current = performance.now() + 750;
    el.scrollTop = el.scrollHeight;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      if (stick.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
      raf2 = requestAnimationFrame(() => {
        if (stick.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [conv?.id, convLoading, scroller, stick]);

  useEffect(() => {
    const el = scroller.current;
    const log = logRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    if (log) ro.observe(log);
    return () => ro.disconnect();
  }, [conv?.id, convLoading, scroller, stick]);
}
