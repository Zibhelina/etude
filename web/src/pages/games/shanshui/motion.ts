/** True when either the system or Etude's own Reduce motion setting asks for stillness. */
export const calmMotion = (): boolean =>
  document.documentElement.dataset.reduceMotion === "on" || (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
