// Drops an ink-wash curtain, swaps the 3D world while nothing shows, and lifts it once the new one renders smoothly.

import { useEffect, useRef, useState } from "react";
import type { GameMode } from "./modes";
import { calmMotion } from "./motion";

export interface CurtainScene {
  readonly mode: GameMode;
  /** Place in today's plan, when the daily path is moving on. */
  readonly step?: { readonly n: number; readonly total: number; readonly reasonEn: string; readonly reasonPt: string };
}

interface Curtain {
  readonly scene: CurtainScene;
  readonly lifting: boolean;
}

/** Milliseconds. `hold` is the shortest time from the first frame to the start of the lift. */
const PACE = { cover: 200, hold: 800, lift: 320 };
const CALM_PACE = { cover: 0, hold: 200, lift: 0 };
/** A frame longer than this is still compiling shaders or uploading textures. */
const SMOOTH_FRAME = 90;
const SMOOTH_FRAMES = 2;
/** Slow devices never render smoothly, so the wait ends here once the new world has been drawn. */
const PATIENCE = 2200;

export function useCurtain() {
  const [curtain, setCurtain] = useState<Curtain | null>(null);
  const frame = useRef(0);
  /** Covered or about to be. Read by input handlers, which must not act on the world being replaced. */
  const busyRef = useRef(false);

  useEffect(() => () => {
    cancelAnimationFrame(frame.current);
    busyRef.current = false;
  }, []);

  /** Runs `swap` behind the closed curtain and `reveal` as it starts to lift. Ignored while another change is under way. */
  const change = (scene: CurtainScene, swap: () => void, reveal: () => void): void => {
    if (busyRef.current) return;
    busyRef.current = true;
    cancelAnimationFrame(frame.current);
    setCurtain({ scene, lifting: false });
    const pace = calmMotion() ? CALM_PACE : PACE;
    const start = performance.now();
    let [last, seen, smooth, swappedAt, liftedAt] = [start, 0, 0, 0, 0];

    const tick = (now: number): void => {
      const took = now - last;
      last = now;
      seen++;
      if (!swappedAt) {
        // The curtain needs a frame of its own to be painted before the swap blocks the page.
        if (seen > 2 && now - start >= pace.cover) {
          swap();
          swappedAt = now;
          seen = 0;
        }
      } else if (!liftedAt) {
        smooth = took <= SMOOTH_FRAME ? smooth + 1 : 0;
        const settled = smooth >= SMOOTH_FRAMES || now - swappedAt >= PATIENCE;
        if (seen > SMOOTH_FRAMES && settled && now - start >= pace.hold) {
          liftedAt = now;
          busyRef.current = false;
          setCurtain({ scene, lifting: true });
          reveal();
        }
      } else if (now - liftedAt >= pace.lift) {
        setCurtain(null);
        return;
      }
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  };

  return { curtain, busyRef, change };
}
