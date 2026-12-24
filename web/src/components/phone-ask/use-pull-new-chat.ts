import { useCallback } from "react";
import { haptic } from "@/lib/haptics";
import { PULL_RING_C } from "./pull-new-chat";
import type { Dispatch, RefObject, SetStateAction } from "react";

interface PullNewChatInput {
  busy: boolean;
  scroller: RefObject<HTMLDivElement | null>;
  empty: boolean;
  newChat: () => void;
  setPullReady: Dispatch<SetStateAction<boolean>>;
  pullStart: RefObject<number | null>;
  pullVibrated: RefObject<boolean>;
  pullProgressRef: RefObject<number>;
  pullReadyRef: RefObject<boolean>;
  pullRafRef: RefObject<number>;
  pullWrapRef: RefObject<HTMLDivElement | null>;
  pullRingRef: RefObject<SVGCircleElement | null>;
  userTouchingRef: RefObject<boolean>;
  settlingUntilRef: RefObject<number>;
}

export function usePullNewChat({ busy, scroller, empty, newChat, setPullReady, pullStart, pullVibrated, pullProgressRef, pullReadyRef, pullRafRef, pullWrapRef, pullRingRef, userTouchingRef, settlingUntilRef }: PullNewChatInput) {
  const resetPullCue = useCallback(() => {
    if (pullRafRef.current) {
      cancelAnimationFrame(pullRafRef.current);
      pullRafRef.current = 0;
    }
    pullProgressRef.current = 0;
    if (pullReadyRef.current) {
      pullReadyRef.current = false;
      setPullReady(false);
    }
    const wrap = pullWrapRef.current;
    if (wrap) {
      wrap.style.transition = "transform 240ms cubic-bezier(0.32, 0.72, 0, 1), opacity 220ms ease";
      wrap.style.opacity = "0";
      wrap.style.transform = "translate3d(0, 22px, 0) scale(0.76)";
    }
    const ring = pullRingRef.current;
    if (ring) ring.style.strokeDashoffset = String(PULL_RING_C);
  }, []);

  // Pull-up overscroll gesture at the bottom of an active chat -> New chat.
  // Only engages once already at the very bottom and actively pulling up; updates cue via rAF DOM transforms.
  const onTouchStartScroll = (e: React.TouchEvent<HTMLDivElement>) => {
    userTouchingRef.current = true;
    settlingUntilRef.current = 0;
    if (empty || busy) return;
    const el = scroller.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= 6;
    if (atBottom && e.touches[0]) {
      pullStart.current = e.touches[0].clientY;
      pullVibrated.current = false;
    } else {
      pullStart.current = null;
    }
  };

  const onTouchMoveScroll = (e: React.TouchEvent<HTMLDivElement>) => {
    if (pullStart.current === null || !e.touches[0]) return;
    const el = scroller.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= 10;
    const dy = pullStart.current - e.touches[0].clientY; // positive when forcing downward/pulling content UP
    if (atBottom && dy > 14) {
      const p = Math.min(1, (dy - 14) / 92);
      pullProgressRef.current = p;
      const isReady = p >= 1;
      if (isReady !== pullReadyRef.current) {
        pullReadyRef.current = isReady;
        setPullReady(isReady);
      }
      if (isReady && !pullVibrated.current) {
        pullVibrated.current = true;
        haptic("rigid");
      }
      if (!pullRafRef.current) {
        pullRafRef.current = requestAnimationFrame(() => {
          pullRafRef.current = 0;
          const curP = pullProgressRef.current;
          const wrap = pullWrapRef.current;
          if (wrap) {
            wrap.style.transition = "none";
            wrap.style.opacity = Math.min(1, curP * 1.45).toFixed(3);
            wrap.style.transform = `translate3d(0, ${((1 - curP) * 22).toFixed(1)}px, 0) scale(${(0.76 + curP * 0.24).toFixed(3)})`;
          }
          const ring = pullRingRef.current;
          if (ring) {
            ring.style.strokeDashoffset = (PULL_RING_C * (1 - Math.max(0.02, curP))).toFixed(2);
          }
        });
      }
    } else if (pullProgressRef.current > 0) {
      resetPullCue();
    }
  };

  const onTouchEndScroll = () => {
    if (pullReadyRef.current) {
      haptic("success");
      newChat();
    }
    pullStart.current = null;
    pullVibrated.current = false;
    resetPullCue();
  };
  return { onTouchStartScroll, onTouchMoveScroll, onTouchEndScroll, resetPullCue };
}
