// Applies themes to the app: a <style id="etude-theme"> with the theme's variables, the `dark` class
// for shadcn's dark: variants, the browser's color-scheme and theme-color, and a localStorage copy
// that index.html applies before the first paint.
import { useEffect, useState } from "react";
import { ACCENTS, BUILTIN_THEMES, DEFAULT_ACCENT, DEFAULT_THEME, accentColor, resolveTheme, themeCss, withAccent, type Scheme, type Theme } from "../../../src/core/themes.ts";
import { api } from "@/lib/api";
import { appPath } from "@/lib/router";

export { ACCENTS, BUILTIN_THEMES, DEFAULT_ACCENT, DEFAULT_THEME, accentColor, resolveTheme, themeCss };
export type { Scheme, Theme };

export const THEME_EVENT = "etude:theme";
const CACHE_KEY = "etude.theme";

const DEFAULT_THEME_OBJ = BUILTIN_THEMES.find((t) => t.id === DEFAULT_THEME) ?? BUILTIN_THEMES[0];
let current: Theme = DEFAULT_THEME_OBJ;
/** Settings → Appearance accent, painted over every theme (null: the theme's own). */
let accent: string | null = DEFAULT_ACCENT;
const darkQuery = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
const prefersDark = () => !!darkQuery?.matches;
/** While the theme editor is open, background syncs leave its live draft alone. */
let previewing = false;

export const currentTheme = () => current;
export const currentAccent = () => accent;
/** An embed shown by another app (Lotus) follows its host; one inside a note page is Etude itself, so it keeps your theme. */
export const isEmbed = () => appPath() === "/embed" && window.parent !== window && new URLSearchParams(location.search).get("host") !== "note";

/** Any CSS color as #rrggbb (or #rrggbbaa when translucent), through a 1px canvas. */
export function toHex(color: string): string | null {
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = "#010203";
  const before = ctx.fillStyle;
  ctx.fillStyle = color;
  // An unparsable value leaves fillStyle as it was.
  if (ctx.fillStyle === before && color.trim().toLowerCase() !== "#010203") return null;
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  const h = (n: number) => n.toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}${a < 255 ? h(a) : ""}`;
}

function setMeta(name: string, content: string) {
  // index.html ships one theme-color per device scheme; once a theme is known, one plain tag is enough.
  const all = document.querySelectorAll<HTMLMetaElement>(`meta[name="${name}"]`);
  all.forEach((x, i) => (i ? x.remove() : x.removeAttribute("media")));
  let m = all[0] ?? null;
  if (!m) {
    m = document.createElement("meta");
    m.name = name;
    document.head.appendChild(m);
  }
  m.content = content;
}

function resolvedBgHex(x: Theme): string {
  const root = document.documentElement;
  const liveVar = typeof getComputedStyle === "function" ? getComputedStyle(root).getPropertyValue("--background").trim() : "";
  const raw = liveVar || x.vars["--background"] || "";
  return (toHex(raw) ?? (x.scheme === "light" ? "#ffffff" : "#141414")).slice(0, 7);
}

/** Puts a theme on the page. `persist: false` is for live previews that may be thrown away; `pure` shows the
 * theme with its own accent instead of the user's (the theme editor and Market try-on, where its own is the point). A
 * theme that follows the device (System) paints its light or dark half and repaints when the device switches. */
export function applyTheme(t: Theme, opts: { persist?: boolean; pure?: boolean } = {}) {
  if (isEmbed()) return;
  let style = document.getElementById("etude-theme") as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement("style");
    style.id = "etude-theme";
    document.head.appendChild(style);
  }
  const paint = (x: Theme) => withAccent(x, opts.pure ? null : accent);
  const shown = paint(resolveTheme(t, prefersDark()));
  const css = themeCss(shown);
  if (style.textContent !== css) style.textContent = css;
  const root = document.documentElement;
  root.classList.toggle("dark", shown.scheme === "dark");
  root.dataset.theme = shown.id;
  const bgOf = (x: Theme) => (toHex(x.vars["--background"] ?? "") ?? (x.scheme === "light" ? "#ffffff" : "#141414")).slice(0, 7);
  const liveBg = resolvedBgHex(shown);
  setMeta("color-scheme", shown.scheme);
  setMeta("theme-color", liveBg);
  current = t;
  if (opts.persist !== false) {
    try {
      // theme-boot.js paints this before the first frame; a System theme keeps both halves so it can pick.
      const half = (x: Theme, activeBg?: string) => ({ id: x.id, scheme: x.scheme, css: themeCss(x), bg: activeBg ?? bgOf(x) });
      const cache = t.pair
        ? { ...half(shown, liveBg), pair: { light: half(paint(resolveTheme(t, false))), dark: half(paint(resolveTheme(t, true))) } }
        : half(paint(t), liveBg);
      localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
    } catch {
      // Private mode or full storage: the theme still applies, it just won't skip the flash next time.
    }
  }
  window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: shown }));
}

// Re-sync theme-color if data-device changes after initial theme paint.
if (typeof MutationObserver !== "undefined" && typeof document !== "undefined") {
  new MutationObserver(() => {
    if (isEmbed()) return;
    const shown = resolveTheme(current, prefersDark());
    setMeta("theme-color", resolvedBgHex(shown));
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-device"] });
}

// The device switched between light and dark: a System theme follows it.
darkQuery?.addEventListener("change", () => {
  if (current.pair && !previewing) applyTheme(current, { persist: false });
});

/** Changes the accent and repaints. `save: false` when the value came from the server. */
export function setAccent(a: string | null, opts: { save?: boolean } = {}) {
  accent = a;
  if (!previewing) applyTheme(current);
  if (opts.save !== false) return api.saveSettings({ accent: a });
}

export function setPreviewing(on: boolean) {
  previewing = on;
}

/** The selected theme as the server has it, falling back to Midnight. */
export async function loadTheme(): Promise<Theme> {
  const s = await api.settings();
  if (s.accent === null || typeof s.accent === "string") accent = s.accent;
  const list: Theme[] = [...BUILTIN_THEMES, ...((s.themes as Theme[]) ?? [])];
  return list.find((t) => t.id === s.theme) ?? DEFAULT_THEME_OBJ;
}

/** Re-reads the selected theme and applies it if it changed (after the assistant ran `theme set`). */
export async function refreshTheme() {
  if (isEmbed() || previewing) return;
  try {
    const before = accent;
    const t = await loadTheme();
    if (themeCss(t) !== themeCss(current) || accent !== before) applyTheme(t);
  } catch {}
}

/** Applies the saved theme now and again whenever the tab comes back (another device or the CLI may have changed it). */
export function startThemeSync() {
  if (isEmbed()) return;
  // The page may be showing a cached theme that `current` doesn't know about, so the first sync always applies.
  let first = true;
  const sync = async () => {
    try {
      const before = accent;
      const t = await loadTheme();
      if (!previewing && (first || themeCss(t) !== themeCss(current) || accent !== before)) applyTheme(t);
      first = false;
    } catch {
      // Offline or a token problem: keep whatever is showing.
    }
  };
  sync();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") sync();
  });
}

/** The page's color scheme: the theme's, or the host's inside an embed. */
export function pageScheme(): Scheme {
  const cs = getComputedStyle(document.documentElement).colorScheme;
  if (/light/.test(cs) && !/dark/.test(cs)) return "light";
  if (/dark/.test(cs)) return "dark";
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

/** Re-renders with the current scheme whenever the theme changes. */
export function useScheme(): Scheme {
  const [scheme, setScheme] = useState<Scheme>(() => pageScheme());
  useEffect(() => {
    const h = () => setScheme(pageScheme());
    window.addEventListener(THEME_EVENT, h);
    return () => window.removeEventListener(THEME_EVENT, h);
  }, []);
  return scheme;
}

/** The accent setting, re-rendering when it changes (here or from another device). */
export function useAccent(): string | null {
  const [a, setA] = useState<string | null>(accent);
  useEffect(() => {
    const h = () => setA(accent);
    window.addEventListener(THEME_EVENT, h);
    return () => window.removeEventListener(THEME_EVENT, h);
  }, []);
  return a;
}
