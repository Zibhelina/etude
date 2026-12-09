// Word-anchored, zoom-proof bilingual Tab-accept spelling & diacritic corrector layer for the Ask composer.
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import type { ComposerCorrection } from "@/lib/composer-spellcheck";
import { cn } from "@/lib/utils";

export interface SpellAcceptFlash {
  start: number;
  end: number;
  id: number;
}

export interface ComposerSpellFieldHandle {
  captureGhost(kind: "accept" | "dismiss"): void;
}

interface PopPos {
  x: number;
  y: number;
  side: "top" | "bottom";
  inView: boolean;
}

interface SpellGhost {
  x: number;
  y: number;
  side: "top" | "bottom";
  word: string;
  kind: "accept" | "dismiss";
  id: number;
}

interface MirrorSpan {
  start: number;
  end: number;
  kind: "mark" | "flash";
  flashId?: number;
}

/** 9px chip padding-left + 1px glass border so the candidate's first letter aligns directly over the target word. */
const TEXT_INSET_X = 10;

function buildMirrorSpans(
  textLength: number,
  correction: ComposerCorrection | null,
  acceptFlash: SpellAcceptFlash | null,
): MirrorSpan[] {
  const spans: MirrorSpan[] = [];
  const hasCorrection =
    correction !== null &&
    correction.start >= 0 &&
    correction.end <= textLength &&
    correction.start < correction.end;
  const hasFlash =
    acceptFlash !== null &&
    acceptFlash.start >= 0 &&
    acceptFlash.end <= textLength &&
    acceptFlash.start < acceptFlash.end;

  if (hasCorrection && correction) {
    spans.push({ start: correction.start, end: correction.end, kind: "mark" });
  }
  if (hasFlash && acceptFlash) {
    const overlapsCorrection =
      hasCorrection &&
      correction !== null &&
      !(acceptFlash.end <= correction.start || acceptFlash.start >= correction.end);
    if (!overlapsCorrection) {
      spans.push({
        start: acceptFlash.start,
        end: acceptFlash.end,
        kind: "flash",
        flashId: acceptFlash.id,
      });
    }
  }
  if (spans.length > 1) {
    spans.sort((a, b) => a.start - b.start);
  }
  return spans;
}

export function ComposerSpellField({
  ref,
  textareaRef,
  textareaClassName,
  text,
  correction,
  acceptFlash,
  suppressed = false,
  onAccept,
  children,
}: {
  ref?: Ref<ComposerSpellFieldHandle>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  textareaClassName: string;
  text: string;
  correction: ComposerCorrection | null;
  acceptFlash: SpellAcceptFlash | null;
  suppressed?: boolean;
  onAccept(): void;
  children: ReactNode;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const [mirrorWidth, setMirrorWidth] = useState(0);
  const [pos, setPos] = useState<PopPos | null>(null);
  const [glide, setGlide] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [ghost, setGhost] = useState<SpellGhost | null>(null);

  const validCorrection =
    !suppressed &&
    correction !== null &&
    correction.start >= 0 &&
    correction.end <= text.length &&
    correction.start < correction.end
      ? correction
      : null;

  const validFlash =
    !suppressed &&
    acceptFlash !== null &&
    acceptFlash.start >= 0 &&
    acceptFlash.end <= text.length &&
    acceptFlash.start < acceptFlash.end
      ? acceptFlash
      : null;

  const spans = buildMirrorSpans(text.length, validCorrection, validFlash);

  const validCorrectionRef = useRef(validCorrection);
  validCorrectionRef.current = validCorrection;

  const lastPosRef = useRef<(PopPos & { word: string }) | null>(null);
  const ghostIdRef = useRef(0);
  const ghostTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearGhost = useCallback(() => {
    if (ghostTimerRef.current !== null) {
      clearTimeout(ghostTimerRef.current);
      ghostTimerRef.current = null;
    }
    setGhost((prev) => (prev ? null : prev));
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      captureGhost(kind: "accept" | "dismiss") {
        const last = lastPosRef.current;
        if (!last || !last.inView || !last.word) return;
        if (ghostTimerRef.current !== null) {
          clearTimeout(ghostTimerRef.current);
          ghostTimerRef.current = null;
        }
        ghostIdRef.current += 1;
        setGhost({
          x: last.x,
          y: last.y,
          side: last.side,
          word: last.word,
          kind,
          id: ghostIdRef.current,
        });
        ghostTimerRef.current = setTimeout(
          () => {
            ghostTimerRef.current = null;
            setGhost(null);
          },
          kind === "accept" ? 120 : 100,
        );
      },
    }),
    [],
  );

  const syncMirrorScroll = useCallback(() => {
    const ta = textareaRef.current;
    const mirror = mirrorRef.current;
    if (ta && mirror) {
      mirror.style.transform = `translate3d(0, ${-ta.scrollTop}px, 0)`;
    }
  }, [textareaRef]);

  const measure = useCallback(
    (fromScroll = false) => {
      const stageEl = stageRef.current;
      const textareaEl = textareaRef.current;
      const markEl = markRef.current;
      const popEl = popRef.current;
      if (!stageEl || !textareaEl || !markEl || !popEl) return;

      syncMirrorScroll();

      const stageRect = stageEl.getBoundingClientRect();
      const scale = stageEl.offsetWidth > 0 ? stageRect.width / stageEl.offsetWidth : 1;
      const rects = markEl.getClientRects();
      const r = rects[0] ?? markEl.getBoundingClientRect();

      const wordLeft = (r.left - stageRect.left) / scale;
      const wordTop = (r.top - stageRect.top) / scale;
      const wordBottom = (r.bottom - stageRect.top) / scale;

      const inView = wordBottom > 2 && wordTop < textareaEl.clientHeight - 2;

      const popW = popEl.offsetWidth || 80;
      const popH = popEl.offsetHeight || 28;
      const x = Math.round(
        Math.max(4, Math.min(wordLeft - TEXT_INSET_X, stageEl.clientWidth - popW - 4)),
      );

      let side: "top" | "bottom" = "top";
      let y = Math.round(wordTop - popH - 5);
      if (stageRect.top + y * scale < 8) {
        side = "bottom";
        y = Math.round(wordBottom + 5);
      }

      const next: PopPos = { x, y, side, inView };
      lastPosRef.current = { ...next, word: validCorrectionRef.current?.suggestion ?? "" };

      if (fromScroll) {
        popEl.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`;
        popEl.dataset.side = next.side;
        if (next.inView) {
          popEl.style.visibility = "";
          popEl.style.opacity = "";
          popEl.style.pointerEvents = "";
        } else {
          popEl.style.visibility = "hidden";
          popEl.style.opacity = "0";
          popEl.style.pointerEvents = "none";
        }
      }

      setPos((prev) =>
        prev &&
        prev.x === next.x &&
        prev.y === next.y &&
        prev.side === next.side &&
        prev.inView === next.inView
          ? prev
          : next,
      );
    },
    [syncMirrorScroll, textareaRef],
  );

  const measureRef = useRef(measure);
  measureRef.current = measure;

  // Lock mirror width to textarea.clientWidth so vertical scrollbar appearance at max-h-52 never drifts line wrapping.
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;

    const syncWidth = () => {
      const w = ta.clientWidth;
      if (w > 0) {
        setMirrorWidth((prev) => (prev === w ? prev : w));
      }
      if (validCorrectionRef.current) {
        measureRef.current();
      }
    };

    syncWidth();

    const onScroll = () => {
      syncMirrorScroll();
      const popEl = popRef.current;
      if (popEl && validCorrectionRef.current) {
        popEl.dataset.scrolling = "true";
        if (scrollTimerRef.current !== null) clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = setTimeout(() => {
          scrollTimerRef.current = null;
          if (popRef.current) delete popRef.current.dataset.scrolling;
        }, 120);
        measureRef.current(true);
      }
    };

    ta.addEventListener("scroll", onScroll, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(syncWidth);
      ro.observe(ta);
    }

    return () => {
      ta.removeEventListener("scroll", onScroll);
      ro?.disconnect();
    };
  }, [syncMirrorScroll, textareaRef]);

  // Cleanup timers on unmount.
  useEffect(() => {
    return () => {
      if (ghostTimerRef.current !== null) clearTimeout(ghostTimerRef.current);
      if (scrollTimerRef.current !== null) clearTimeout(scrollTimerRef.current);
    };
  }, []);

  // Measure synchronously before paint whenever correction, text, or locked mirror width changes.
  useLayoutEffect(() => {
    const ta = textareaRef.current;
    if (ta && ta.clientWidth > 0 && ta.clientWidth !== mirrorWidth) {
      setMirrorWidth(ta.clientWidth);
    }

    if (spans.length > 0) {
      syncMirrorScroll();
    }

    if (!validCorrection) {
      setPos(null);
      setHovered(false);
      lastPosRef.current = null;
      return;
    }

    // Immediately clear any lingering exit ghost if a new correction appears.
    clearGhost();
    measure();
  }, [validCorrection, text, mirrorWidth, spans.length, syncMirrorScroll, measure, clearGhost, textareaRef]);

  // Re-measure on popover size changes, window resize, and webfont completion.
  useEffect(() => {
    if (!validCorrection) return;
    let cancelled = false;

    const onResize = () => measureRef.current();
    window.addEventListener("resize", onResize, { passive: true });

    let popRo: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && popRef.current) {
      popRo = new ResizeObserver(() => measureRef.current());
      popRo.observe(popRef.current);
    }

    if (typeof document !== "undefined" && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) measureRef.current();
      });
    }

    return () => {
      cancelled = true;
      window.removeEventListener("resize", onResize);
      popRo?.disconnect();
    };
  }, [validCorrection]);

  const isVisible = Boolean(validCorrection && pos && pos.inView);

  // Keep initial entrance static at the measured word (no diagonal fly-in from (0,0)), then enable glide on next frame.
  useEffect(() => {
    if (!isVisible) {
      setGlide(false);
      return;
    }
    const raf = requestAnimationFrame(() => setGlide(true));
    return () => cancelAnimationFrame(raf);
  }, [isVisible]);

  let mirrorNodes: ReactNode = null;
  if (spans.length > 0) {
    const parts: ReactNode[] = [];
    let cursor = 0;
    for (const s of spans) {
      if (s.start > cursor) {
        parts.push(text.slice(cursor, s.start));
      }
      if (s.kind === "mark") {
        parts.push(
          <mark key="spell-mark" ref={markRef} className="achat-spell-mark">
            {text.slice(s.start, s.end)}
          </mark>,
        );
      } else {
        parts.push(
          <mark key={`spell-flash-${s.flashId}`} className="achat-spell-flash">
            {text.slice(s.start, s.end)}
          </mark>,
        );
      }
      cursor = s.end;
    }
    if (cursor < text.length) {
      parts.push(text.slice(cursor));
    }
    parts.push("\u200b");
    mirrorNodes = parts;
  }

  return (
    <div
      ref={stageRef}
      className="achat-input-stage"
      data-spell-hover={hovered && validCorrection ? "true" : undefined}
    >
      <div className="achat-spell-backdrop" aria-hidden="true">
        <div
          ref={mirrorRef}
          className={cn("achat-spell-mirror", textareaClassName)}
          style={mirrorWidth ? { width: `${mirrorWidth}px` } : undefined}
        >
          {mirrorNodes}
        </div>
      </div>

      {children}

      {validCorrection && (
        <div
          ref={popRef}
          data-spell-suggest
          data-side={pos?.side ?? "top"}
          data-glide={glide ? "true" : "false"}
          data-ready={isVisible ? "true" : "false"}
          className="achat-spell-pop"
          style={
            isVisible && pos
              ? { transform: `translate3d(${pos.x}px, ${pos.y}px, 0)` }
              : { visibility: "hidden", opacity: 0, pointerEvents: "none" }
          }
        >
          <button
            type="button"
            tabIndex={-1}
            className="achat-spell-chip"
            onMouseDown={(e) => e.preventDefault()}
            onPointerDown={(e) => e.preventDefault()}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            onClick={onAccept}
          >
            <span className="achat-spell-word">{validCorrection.suggestion}</span>
            <kbd className="achat-spell-kbd">Tab</kbd>
          </button>
        </div>
      )}

      {ghost && (
        <div
          key={ghost.id}
          aria-hidden="true"
          data-kind={ghost.kind}
          data-side={ghost.side}
          className="achat-spell-ghost"
          style={{ transform: `translate3d(${ghost.x}px, ${ghost.y}px, 0)` }}
        >
          <span className="achat-spell-chip is-ghost">
            <span className="achat-spell-word">{ghost.word}</span>
            <kbd className="achat-spell-kbd">Tab</kbd>
          </span>
        </div>
      )}

      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {validCorrection ? `Suggestion: ${validCorrection.suggestion}, press Tab to apply` : ""}
      </span>
    </div>
  );
}
