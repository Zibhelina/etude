// Etude scrollbar: hidden at rest, fades in smoothly only on genuine user scroll/drag
// (never on programmatic auto-scroll while an agent is thinking/streaming, scroll-anchoring, or pane zoom).
// Skips phone / coarse-pointer devices.
const reduced = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;

const SCROLL_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  " ",
]);

type Bar = { on: boolean; value: number; raf: number; timer: ReturnType<typeof setTimeout> | undefined };
const bars = new WeakMap<Element, Bar>();
const suppressedAt = new WeakMap<Element, number>();

/** Mark an element as scrolling programmatically so its scrollbar stays hidden. */
export function suppressScrollbar(el: Element | null | undefined) {
  if (!el) return;
  suppressedAt.set(el, performance.now());
}

function setAlpha(el: HTMLElement, v: number) {
  if (v <= 0) {
    delete el.dataset.scrolling;
    el.style.removeProperty("--sbA");
  } else {
    if (el.dataset.scrolling !== "1") el.dataset.scrolling = "1";
    // --sbA is inherited: changing it on <html> restyles the whole page, so the page's own bar doesn't fade.
    if (el.localName !== "html") el.style.setProperty("--sbA", v >= 1 ? "1" : v.toFixed(3));
  }
}

function fade(el: HTMLElement, bar: Bar, to: number, ms: number) {
  if (bar.raf) {
    cancelAnimationFrame(bar.raf);
    bar.raf = 0;
  }
  const from = bar.value;
  if (el.localName === "html" || Math.abs(from - to) < 0.005 || reduced?.matches || ms <= 0) {
    bar.value = to;
    setAlpha(el, to);
    return;
  }
  const t0 = performance.now();
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / ms);
    const eased = 1 - (1 - k) * (1 - k);
    const v = from + (to - from) * eased;
    bar.value = v;
    if (k >= 1) {
      bar.raf = 0;
      bar.value = to;
      setAlpha(el, to);
      return;
    }
    setAlpha(el, v);
    bar.raf = requestAnimationFrame(step);
  };
  bar.raf = requestAnimationFrame(step);
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function isOnScrollbarTrack(el: HTMLElement, e: PointerEvent): boolean {
  const canY = el.scrollHeight > el.clientHeight + 1;
  const canX = el.scrollWidth > el.clientWidth + 1;
  if (!canY && !canX) return false;
  if (el === document.documentElement) {
    if (canY && e.clientX >= el.clientWidth && e.clientX <= window.innerWidth) return true;
    if (canX && e.clientY >= el.clientHeight && e.clientY <= window.innerHeight) return true;
    return false;
  }
  const r = el.getBoundingClientRect();
  const scaleX = el.offsetWidth ? r.width / el.offsetWidth : 1;
  const scaleY = el.offsetHeight ? r.height / el.offsetHeight : 1;
  if (canY) {
    const trackLeft = r.left + (el.clientLeft + el.clientWidth) * scaleX;
    if (e.clientX >= trackLeft && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return true;
  }
  if (canX) {
    const trackTop = r.top + (el.clientTop + el.clientHeight) * scaleY;
    if (e.clientY >= trackTop && e.clientY <= r.bottom && e.clientX >= r.left && e.clientX <= r.right) return true;
  }
  return false;
}

export function startScrollbars() {
  if (typeof document === "undefined") return;
  if (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) return;

  let lastUserInputAt = -Infinity;
  let touchActive = false;
  let lastTouchEndAt = -Infinity;
  let dragEl: HTMLElement | null = null;

  const scheduleHide = (el: HTMLElement, bar: Bar) => {
    if (bar.timer !== undefined) clearTimeout(bar.timer);
    bar.timer = setTimeout(() => {
      bar.timer = undefined;
      if (dragEl === el) return;
      bar.on = false;
      fade(el, bar, 0, 320);
    }, 650);
  };

  const reveal = (el: HTMLElement, hold = false) => {
    let bar = bars.get(el);
    if (!bar) bars.set(el, (bar = { on: false, value: 0, raf: 0, timer: undefined }));
    if (!bar.on) {
      bar.on = true;
      fade(el, bar, 1, 90);
    }
    if (hold) {
      if (bar.timer !== undefined) {
        clearTimeout(bar.timer);
        bar.timer = undefined;
      }
    } else {
      scheduleHide(el, bar);
    }
  };

  document.addEventListener(
    "wheel",
    (e) => {
      if (!e.isTrusted || e.ctrlKey || e.metaKey) return;
      lastUserInputAt = performance.now();
    },
    { capture: true, passive: true },
  );

  document.addEventListener(
    "touchstart",
    () => {
      touchActive = true;
      lastUserInputAt = performance.now();
    },
    { capture: true, passive: true },
  );

  document.addEventListener(
    "touchmove",
    () => {
      touchActive = true;
      lastUserInputAt = performance.now();
    },
    { capture: true, passive: true },
  );

  const onTouchEnd = () => {
    touchActive = false;
    lastTouchEndAt = performance.now();
  };
  document.addEventListener("touchend", onTouchEnd, { capture: true, passive: true });
  document.addEventListener("touchcancel", onTouchEnd, { capture: true, passive: true });

  document.addEventListener(
    "keydown",
    (e) => {
      if (!e.isTrusted || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!SCROLL_KEYS.has(e.key)) return;
      if (e.key === " " && isEditableTarget(e.target)) return;
      lastUserInputAt = performance.now();
    },
    { capture: true, passive: true },
  );

  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!e.isTrusted || e.button !== 0) return;
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (!el || !isOnScrollbarTrack(el, e)) return;
      dragEl = el;
      lastUserInputAt = performance.now();
      reveal(el, true);
    },
    { capture: true, passive: true },
  );

  const releaseDrag = () => {
    if (!dragEl) return;
    const el = dragEl;
    dragEl = null;
    const bar = bars.get(el);
    if (bar?.on) scheduleHide(el, bar);
  };
  window.addEventListener("pointerup", releaseDrag, { capture: true, passive: true });
  window.addEventListener("pointercancel", releaseDrag, { capture: true, passive: true });
  window.addEventListener("blur", releaseDrag);

  document.addEventListener(
    "scroll",
    (e) => {
      if (document.documentElement.dataset.device === "phone") return;
      const el = (e.target instanceof HTMLElement ? e.target : document.documentElement) as HTMLElement;
      const now = performance.now();
      const supAt = suppressedAt.get(el);
      if (supAt !== undefined && now - supAt <= 80 && lastUserInputAt < supAt) return;

      const userDrag = dragEl === el;
      const userWheelOrKey = now - lastUserInputAt <= 260;
      const userTouch = touchActive || (now - lastTouchEndAt <= 1400 && Boolean(bars.get(el)?.on));
      if (!userDrag && !userWheelOrKey && !userTouch) return;

      reveal(el, userDrag);
    },
    { capture: true, passive: true },
  );
}
