// Following one pointer during a resize or drag.
export interface PointerSpot {
  x: number;
  y: number;
  /** The farthest the pointer has been from where it started, horizontally. */
  reach: number;
}

/**
 * Draws moves at most once a frame. Releasing drops any queued frame and reports the final position right away.
 * A cancelled drag reports null, and stopping it with the returned function reports nothing.
 */
export function followPointer(
  target: HTMLElement | Window,
  start: { clientX: number; clientY: number },
  move: (spot: PointerSpot) => void,
  end: (spot: PointerSpot | null) => void,
): () => void {
  let frame = 0;
  let spot: PointerSpot = { x: start.clientX, y: start.clientY, reach: 0 };
  const read = (event: PointerEvent) => {
    spot = { x: event.clientX, y: event.clientY, reach: Math.max(spot.reach, Math.abs(event.clientX - start.clientX)) };
  };
  const onMove = (event: Event) => {
    read(event as PointerEvent);
    if (!frame) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        move(spot);
      });
    }
  };
  const stop = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    target.removeEventListener("pointermove", onMove);
    target.removeEventListener("pointerup", onUp);
    target.removeEventListener("pointercancel", onCancel);
    target.removeEventListener("lostpointercapture", onCancel);
  };
  const onUp = (event: Event) => {
    read(event as PointerEvent);
    stop();
    end(spot);
  };
  const onCancel = () => {
    stop();
    end(null);
  };
  target.addEventListener("pointermove", onMove);
  target.addEventListener("pointerup", onUp);
  target.addEventListener("pointercancel", onCancel);
  target.addEventListener("lostpointercapture", onCancel);
  return stop;
}
