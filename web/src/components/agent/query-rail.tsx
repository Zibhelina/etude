// Minimal vertical dot rail beside the Ask chat to jump quickly across older user queries.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";
import { atQueryBottom, isPointerInQueryRailMargin, pickActiveQueryIndex, type QueryRailEntry } from "./query-rail-model";
import "./query-rail.css";

interface QueryRailProps {
  items: readonly QueryRailEntry[];
  scrollerRef: React.RefObject<HTMLDivElement | null>;
  following: React.RefObject<boolean>;
  containerRef?: React.RefObject<HTMLDivElement | null>;
  onBeforeJump?: () => void;
}

const MIN_VISIBLE_WIDTH = 340;
const TIGHT_WIDTH = 680;
const DENSE_THRESHOLD = 20;

function reducedMotion(): boolean {
  return typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function findUserNode(scroller: HTMLElement, id: string): HTMLElement | null {
  const nodes = scroller.querySelectorAll<HTMLElement>("[data-agent-msg-id]");
  for (const node of nodes) {
    if (node.dataset.agentMsgId === id) return node;
  }
  return null;
}

function relativeTop(node: HTMLElement, scroller: HTMLElement): number {
  const nRect = node.getBoundingClientRect();
  const sRect = scroller.getBoundingClientRect();
  return nRect.top - sRect.top + scroller.scrollTop;
}

export const QueryRail = memo(function QueryRail({ items, scrollerRef, following, containerRef, onBeforeJump }: QueryRailProps) {
  const { fmtTime } = useI18n();
  const railRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const flashTimer = useRef<number | null>(null);
  const rafId = useRef<number | null>(null);

  const [active, setActive] = useState(() => Math.max(0, items.length - 1));
  const [hovered, setHovered] = useState<{ index: number; top: number } | null>(null);
  const [marginRevealed, setMarginRevealed] = useState(false);
  const marginRevealedRef = useRef(false);
  // 0: hidden (<340), 1: tight (340..679), 2: wide (>=680) — avoids re-rendering on intermediate resize pixels.
  const [widthTier, setWidthTier] = useState<0 | 1 | 2>(2);
  const [overflowing, setOverflowing] = useState(false);

  const count = items.length;
  const dense = count > DENSE_THRESHOLD;
  const tight = widthTier === 1;
  const hidden = count < 2 || widthTier === 0;
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;

  const idList = useMemo(() => items.map((it) => it.id), [items]);
  const cachedTopsRef = useRef<number[] | null>(null);
  const layout = useRef<{ width: number; ids: string[] } | null>(null);

  const measureOffsets = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller || idList.length < 2 || scroller.clientHeight === 0 || hiddenRef.current) {
      cachedTopsRef.current = null;
      return;
    }
    const nodes = scroller.querySelectorAll<HTMLElement>("[data-agent-msg-id]");
    const byId = new Map<string, HTMLElement>();
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const id = node.dataset.agentMsgId;
      if (id) byId.set(id, node);
    }
    const sRect = scroller.getBoundingClientRect();
    const sTop = scroller.scrollTop;
    const tops = new Array<number>(idList.length);
    let last = 0;
    for (let i = 0; i < idList.length; i++) {
      const node = byId.get(idList[i]);
      if (node) last = node.getBoundingClientRect().top - sRect.top + sTop;
      tops[i] = last;
    }
    cachedTopsRef.current = tops;
    return { byId, tops };
  }, [idList, scrollerRef]);

  const scheduleCompute = useCallback(
    (invalidate = false) => {
      if (invalidate) cachedTopsRef.current = null;
      if (rafId.current !== null) return;
      rafId.current = window.requestAnimationFrame(() => {
        rafId.current = null;
        const scroller = scrollerRef.current;
        if (!scroller || count < 2 || hiddenRef.current) return;
        const { scrollTop, clientHeight, scrollHeight, clientWidth } = scroller;
        if (!clientHeight) return;
        // The log can grow before the chat adjusts scrollTop. Defer height-only changes
        // while following, but refresh once for reflow or a different history.
        const pinned = atQueryBottom(scrollTop, clientHeight, scrollHeight, following.current);
        const prev = layout.current;
        const historyChanged = prev && prev.ids !== idList &&
          (prev.ids.length !== count || idList.some((id, i) => id !== prev.ids[i]));
        const resized = prev && prev.width !== clientWidth;
        if (!prev || resized || prev.ids !== idList) layout.current = { width: clientWidth, ids: idList };
        if (historyChanged || resized || (!pinned && !cachedTopsRef.current)) measureOffsets();
        const tops = cachedTopsRef.current;
        if (pinned) setActive(count - 1);
        else if (tops) setActive(pickActiveQueryIndex(tops, scrollTop, clientHeight, scrollHeight));
      });
    },
    [count, idList, scrollerRef, following, measureOffsets],
  );

  // Track scroller width tier, scroll position (O(log N) over cached offsets), and content geometry changes.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;

    const applyWidth = (w: number) => {
      const eff = w || 800;
      const tier: 0 | 1 | 2 = eff < MIN_VISIBLE_WIDTH ? 0 : eff < TIGHT_WIDTH ? 1 : 2;
      hiddenRef.current = count < 2 || tier === 0;
      setWidthTier((prev) => (prev === tier ? prev : tier));
    };
    applyWidth(scroller.clientWidth);
    scheduleCompute(true);

    const onScroll = () => {
      if (!hiddenRef.current) scheduleCompute(false);
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver((entries) => {
        for (let i = 0; i < entries.length; i++) {
          if (entries[i].target === scroller) {
            const w = entries[i].contentBoxSize?.[0]?.inlineSize ?? scroller.clientWidth;
            applyWidth(w);
          }
        }
        if (!hiddenRef.current) scheduleCompute(true);
      });
      ro.observe(scroller);
      const log = scroller.querySelector("[data-agent-log]");
      if (log) ro.observe(log);
    }

    return () => {
      scroller.removeEventListener("scroll", onScroll);
      ro?.disconnect();
      if (rafId.current !== null) {
        window.cancelAnimationFrame(rafId.current);
        rafId.current = null;
      }
    };
  }, [scrollerRef, scheduleCompute, count]);

  // Keep track overflow mask updated & center the active pip in very long chats.
  useEffect(() => {
    const track = trackRef.current;
    if (!track || hidden) {
      setOverflowing(false);
      return;
    }
    const isOver = track.scrollHeight > track.clientHeight + 2;
    setOverflowing(isOver);
    if (!isOver) return;
    const btn = btnRefs.current[active];
    if (!btn) return;
    const target = btn.offsetTop - track.clientHeight / 2 + btn.clientHeight / 2;
    track.scrollTo({ top: Math.max(0, target), behavior: reducedMotion() ? "auto" : "smooth" });
  }, [active, count, hidden]);

  // Forward wheel scroll over the rail to the chat scroller unless the rail track itself can scroll in that direction.
  useEffect(() => {
    const track = trackRef.current;
    if (!track || hidden) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.deltaY === 0) return;
      const scroller = scrollerRef.current;
      if (!scroller) return;
      const dy =
        e.deltaMode === 1
          ? e.deltaY * 20
          : e.deltaMode === 2
            ? e.deltaY * scroller.clientHeight
            : e.deltaY;
      const trackOverflows = track.scrollHeight > track.clientHeight + 2;
      const canTrackScroll =
        trackOverflows &&
        (dy < 0
          ? track.scrollTop > 0
          : track.scrollTop + track.clientHeight < track.scrollHeight - 1);
      if (canTrackScroll) return;
      e.preventDefault();
      scroller.scrollTop += dy;
    };
    track.addEventListener("wheel", onWheel, { passive: false });
    return () => track.removeEventListener("wheel", onWheel);
  }, [scrollerRef, hidden]);

  useEffect(() => {
    return () => {
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    };
  }, []);

  // Reveal the rail whenever a mouse/pen pointer enters the right margin past the composer/column.
  useEffect(() => {
    const setRevealed = (next: boolean) => {
      if (marginRevealedRef.current === next) return;
      marginRevealedRef.current = next;
      setMarginRevealed(next);
    };
    if (hidden) {
      setRevealed(false);
      return;
    }
    const container =
      containerRef?.current ??
      scrollerRef.current?.parentElement?.parentElement ??
      scrollerRef.current?.parentElement;
    if (!container) return;

    let cachedBounds: { containerLeft: number; containerRight: number; contentRight: number | null; at: number } | null = null;
    const measureBounds = () => {
      const cRect = container.getBoundingClientRect();
      const anchor =
        container.querySelector<HTMLElement>("[data-agent-composer-wrap] .achat-composer") ??
        container.querySelector<HTMLElement>("[data-agent-log]");
      const contentRight = anchor ? anchor.getBoundingClientRect().right : null;
      cachedBounds = { containerLeft: cRect.left, containerRight: cRect.right, contentRight, at: performance.now() };
      return cachedBounds;
    };
    const invalidate = () => {
      cachedBounds = null;
    };

    let frame = 0, clientX = 0;
    const reveal = () => {
      frame = 0;
      const now = performance.now();
      const b = cachedBounds && now - cachedBounds.at < 200 ? cachedBounds : measureBounds();
      setRevealed(isPointerInQueryRailMargin(clientX, b.containerLeft, b.containerRight, b.contentRight));
    };
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === "touch" || (e.buttons && !marginRevealedRef.current)) return;
      clientX = e.clientX;
      if (!frame) frame = window.requestAnimationFrame(reveal);
    };
    const onPointerLeave = () => {
      window.cancelAnimationFrame(frame);
      frame = 0;
      setRevealed(false);
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(invalidate);
      ro.observe(container);
      const wrap = container.querySelector<HTMLElement>("[data-agent-composer-wrap]");
      if (wrap) ro.observe(wrap);
    }

    container.addEventListener("pointermove", onPointerMove, { passive: true });
    container.addEventListener("pointerenter", invalidate, { passive: true });
    container.addEventListener("pointerleave", onPointerLeave, { passive: true });
    window.addEventListener("resize", invalidate, { passive: true });
    window.addEventListener("blur", onPointerLeave);

    return () => {
      window.cancelAnimationFrame(frame);
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerenter", invalidate);
      container.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("resize", invalidate);
      window.removeEventListener("blur", onPointerLeave);
      ro?.disconnect();
    };
  }, [containerRef, scrollerRef, hidden]);

  // Dismiss hover tooltip if item count shrinks out from under it.
  useEffect(() => {
    setHovered((cur) => (cur && cur.index >= count ? null : cur));
  }, [count]);

  const showTipFor = useCallback((index: number, el: HTMLButtonElement) => {
    const rail = railRef.current;
    if (!rail) return;
    const rRect = rail.getBoundingClientRect();
    const bRect = el.getBoundingClientRect();
    const rawTop = bRect.top - rRect.top + bRect.height / 2;
    const clampedTop = Math.max(18, Math.min(Math.max(18, rRect.height - 18), rawTop));
    setHovered({ index, top: clampedTop });
  }, []);

  const jumpTo = useCallback(
    (index: number) => {
      const entry = items[index];
      const scroller = scrollerRef.current;
      if (!entry || !scroller) return;
      const measured = cachedTopsRef.current ? null : measureOffsets();
      const node = measured ? measured.byId.get(entry.id) : findUserNode(scroller, entry.id);
      if (!node) return;

      onBeforeJump?.();
      setActive(index);
      const offset = measured ? measured.tops[index] : relativeTop(node, scroller);
      const top = Math.max(0, offset - 20);
      scroller.scrollTo({ top, behavior: reducedMotion() ? "auto" : "smooth" });

      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
      for (const prev of scroller.querySelectorAll(".agent-query-flash")) {
        prev.classList.remove("agent-query-flash");
      }
      // Restart animation if re-clicking the same message.
      void node.offsetWidth;
      node.classList.add("agent-query-flash");
      flashTimer.current = window.setTimeout(() => {
        node.classList.remove("agent-query-flash");
        flashTimer.current = null;
      }, 980);
    },
    [items, scrollerRef, onBeforeJump, measureOffsets],
  );

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setHovered(null);
        e.currentTarget.blur();
        return;
      }
      let next = -1;
      if (e.key === "ArrowDown" || e.key === "j") next = Math.min(count - 1, index + 1);
      else if (e.key === "ArrowUp" || e.key === "k") next = Math.max(0, index - 1);
      else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = count - 1;
      if (next < 0 || next === index) return;
      e.preventDefault();
      const target = btnRefs.current[next];
      target?.focus();
      if (target) showTipFor(next, target);
    },
    [count, showTipFor],
  );

  const preview = !hidden && hovered !== null ? items[hovered.index] : null;
  const tipOpen = Boolean(preview && hovered);
  const tipPresence = usePresence(tipOpen, EXIT_MS.tip);
  const shownPreview = useRetainedValue(preview, tipPresence.mounted);
  const shownHovered = useRetainedValue(preview ? hovered : null, tipPresence.mounted);

  if (hidden) return null;

  const previewTime = shownPreview?.created
    ? (() => {
        const ms = Date.parse(shownPreview.created);
        return Number.isFinite(ms) ? fmtTime(ms, { hour: "numeric", minute: "2-digit" }) : null;
      })()
    : null;

  return (
    <nav
      ref={railRef}
      aria-label="Jump to message"
      data-agent-query-rail
      data-dense={dense ? "true" : undefined}
      data-tight={tight ? "true" : undefined}
      data-revealed={marginRevealed ? "true" : undefined}
      className="agent-qrail phone:hidden"
      onMouseLeave={() => setHovered(null)}
    >
      <div
        ref={trackRef}
        data-overflow={overflowing ? "true" : undefined}
        className="agent-qrail-track"
        onScroll={() => {
          if (hovered !== null) {
            const el = btnRefs.current[hovered.index];
            if (el) showTipFor(hovered.index, el);
          }
        }}
      >
        {items.map((item, i) => {
          const isActive = i === active;
          return (
            <button
              key={item.id}
              ref={(el) => {
                btnRefs.current[i] = el;
              }}
              type="button"
              data-query-dot={i}
              data-active={isActive ? "true" : undefined}
              aria-current={isActive ? "location" : undefined}
              aria-label={`Query ${i + 1} of ${count}: ${item.label}`}
              className="agent-qrail-btn"
              onMouseEnter={(e) => showTipFor(i, e.currentTarget)}
              onFocus={(e) => showTipFor(i, e.currentTarget)}
              onBlur={() => setHovered((cur) => (cur?.index === i ? null : cur))}
              onClick={() => jumpTo(i)}
              onKeyDown={(e) => onKeyDown(e, i)}
            >
              <span className="agent-qrail-pip" aria-hidden="true" />
            </button>
          );
        })}
      </div>

      {tipPresence.mounted && shownPreview && shownHovered && (
        <div
          role="tooltip"
          data-query-rail-tip
          className="agent-qrail-tip"
          style={{ top: shownHovered.top }}
          {...tipPresence.props}
        >
          <div className="agent-qrail-tip-meta">
            <span
              className="agent-qrail-tip-dot"
              data-active={shownHovered.index === active ? "true" : undefined}
              aria-hidden="true"
            />
            <span>{shownHovered.index + 1} / {count}</span>
            {previewTime && (
              <>
                <span aria-hidden="true">·</span>
                <span>{previewTime}</span>
              </>
            )}
            {shownHovered.index === active && (
              <span className="agent-qrail-tip-now">In view</span>
            )}
          </div>
          <div className="agent-qrail-tip-text">{shownPreview.label}</div>
        </div>
      )}
    </nav>
  );
});
