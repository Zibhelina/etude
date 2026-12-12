// The Etude 3 scrollbar: hidden at rest, revealed via a data attribute while scrolling and cleared ~0.7 s
// after scroll stops (zero JS requestAnimationFrame loops).
const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>();

export function startScrollbars() {
  document.addEventListener(
    "scroll",
    (e) => {
      const el = (e.target instanceof HTMLElement ? e.target : document.documentElement) as HTMLElement;
      if (el.dataset.scrolling !== "1") el.dataset.scrolling = "1";
      const prev = timers.get(el);
      if (prev !== undefined) clearTimeout(prev);
      timers.set(
        el,
        setTimeout(() => {
          timers.delete(el);
          delete el.dataset.scrolling;
        }, 700),
      );
    },
    { capture: true, passive: true },
  );
}
