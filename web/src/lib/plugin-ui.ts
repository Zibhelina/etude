// Shared external store managing active plugin `ui.style` stylesheets, `ui.layout` overrides,
// custom `ui.screen` frame registrations, optional home-screen opt-in, and Safe Mode recovery.
import { useSyncExternalStore } from "react";
import { sanitizePluginCss } from "../../../src/core/plugin-css.ts";
import {
  hasLayoutOverrides,
  LAYOUT_DATA_ATTRS,
  layoutDataAttributes,
  layoutToCss,
  mergePluginLayouts,
  sanitizePluginLayout,
  type PluginLayoutConfig,
} from "../../../src/core/plugin-layout.ts";

export const SAFE_MODE_KEY = "etude.plugins.safeUi";
export const HOME_SCREEN_KEY = "etude.plugins.homeScreen";
export const PLUGIN_UI_CHANGED_EVENT = "etude:plugin-ui-changed";
export const PLUGIN_UI_RESET_EVENT = "etude:plugin-ui-reset";

export interface PluginScreenMeta {
  id: string;
  title: string;
  view: string;
  replaceHome?: boolean;
}

export interface PluginHomeScreenOptIn {
  pluginId: string;
  screenId: string;
}

export interface PluginUiEntry {
  manifestCss: string;
  runtimeCss: string;
  cssWarnings: string[];
  manifestLayout: PluginLayoutConfig | null;
  runtimeLayout: PluginLayoutConfig | null;
  layoutWarnings: string[];
  screens: PluginScreenMeta[];
}

export interface PluginUiSummary {
  pluginId: string;
  hasStyle: boolean;
  hasManifestStyle: boolean;
  hasRuntimeStyle: boolean;
  hasLayout: boolean;
  hasManifestLayout: boolean;
  hasRuntimeLayout: boolean;
  warningCount: number;
  warnings: string[];
  screens: PluginScreenMeta[];
}

export interface PluginUiSnapshot {
  safeMode: boolean;
  homeScreen: PluginHomeScreenOptIn | null;
  mergedLayout: PluginLayoutConfig;
  summaries: PluginUiSummary[];
  hasAnyOverride: boolean;
  hasAnyRuntimeOverride: boolean;
}

const entries = new Map<string, PluginUiEntry>();
const screenFrames = new Map<string, Set<HTMLIFrameElement>>();
const subs = new Set<() => void>();

function readInitialSafeMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("safe-ui") === "1") {
      localStorage.setItem(SAFE_MODE_KEY, "1");
      return true;
    }
    return localStorage.getItem(SAFE_MODE_KEY) === "1";
  } catch {
    return false;
  }
}

function readInitialHomeScreen(): PluginHomeScreenOptIn | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(HOME_SCREEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PluginHomeScreenOptIn>;
    if (typeof parsed?.pluginId === "string" && parsed.pluginId && typeof parsed?.screenId === "string" && parsed.screenId) {
      return { pluginId: parsed.pluginId, screenId: parsed.screenId };
    }
  } catch {}
  return null;
}

let safeMode = readInitialSafeMode();
let homeScreen: PluginHomeScreenOptIn | null = readInitialHomeScreen();

function getOrCreate(pluginId: string): PluginUiEntry {
  let e = entries.get(pluginId);
  if (!e) {
    e = {
      manifestCss: "",
      runtimeCss: "",
      cssWarnings: [],
      manifestLayout: null,
      runtimeLayout: null,
      layoutWarnings: [],
      screens: [],
    };
    entries.set(pluginId, e);
  }
  return e;
}

function buildSnapshot(): PluginUiSnapshot {
  const ids = [...entries.keys()].sort();
  const layouts: PluginLayoutConfig[] = [];
  const summaries: PluginUiSummary[] = [];

  for (const id of ids) {
    const e = entries.get(id)!;
    const hasManifestLayout = !!e.manifestLayout && hasLayoutOverrides(e.manifestLayout);
    const hasRuntimeLayout = !!e.runtimeLayout && hasLayoutOverrides(e.runtimeLayout);
    if (hasManifestLayout && e.manifestLayout) layouts.push(e.manifestLayout);
    if (hasRuntimeLayout && e.runtimeLayout) layouts.push(e.runtimeLayout);
    const hasManifestStyle = e.manifestCss.length > 0;
    const hasRuntimeStyle = e.runtimeCss.length > 0;
    const warnings = [...e.cssWarnings, ...e.layoutWarnings];
    summaries.push({
      pluginId: id,
      hasStyle: hasManifestStyle || hasRuntimeStyle,
      hasManifestStyle,
      hasRuntimeStyle,
      hasLayout: hasManifestLayout || hasRuntimeLayout,
      hasManifestLayout,
      hasRuntimeLayout,
      warningCount: warnings.length,
      warnings,
      screens: e.screens,
    });
  }

  const mergedLayout = mergePluginLayouts(layouts);
  const hasAnyOverride = summaries.some((s) => s.hasStyle || s.hasLayout);
  const hasAnyRuntimeOverride = summaries.some((s) => s.hasRuntimeStyle || s.hasRuntimeLayout);
  return { safeMode, homeScreen, mergedLayout, summaries, hasAnyOverride, hasAnyRuntimeOverride };
}

let cachedSnapshot: PluginUiSnapshot = buildSnapshot();

function ensureStyleElement(attr: string, value: string, anchor: Element | null): HTMLStyleElement {
  let el = document.head.querySelector<HTMLStyleElement>(`style[${attr}="${CSS.escape(value)}"]`);
  if (!el) {
    el = document.createElement("style");
    el.setAttribute(attr, value);
    if (anchor && anchor.parentNode === document.head) {
      anchor.insertAdjacentElement("afterend", el);
    } else {
      document.head.appendChild(el);
    }
  } else if (anchor && anchor.parentNode === document.head) {
    // Keep plugin override order deterministic after `#etude-theme`.
    if ((anchor.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) === 0) {
      anchor.insertAdjacentElement("afterend", el);
    }
  }
  return el;
}

/** Applies (or strips, in Safe Mode) all active plugin layout attributes and `<style>` tags. */
export function applyPluginUiToDom(snap: PluginUiSnapshot = cachedSnapshot) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;

  if (snap.safeMode) {
    for (const attr of LAYOUT_DATA_ATTRS) root.removeAttribute(attr);
    for (const el of document.head.querySelectorAll("style[data-etude-plugin-layout], style[data-etude-plugin-style]")) {
      el.remove();
    }
    return;
  }

  const attrs = layoutDataAttributes(snap.mergedLayout);
  for (const attr of LAYOUT_DATA_ATTRS) {
    const val = attrs[attr];
    if (val !== undefined) {
      if (root.getAttribute(attr) !== val) root.setAttribute(attr, val);
    } else {
      root.removeAttribute(attr);
    }
  }

  const themeEl = document.getElementById("etude-theme");
  const layoutIds = snap.summaries.filter((s) => s.hasLayout).map((s) => s.pluginId);
  const layoutCss = layoutIds.length > 0 ? layoutToCss(layoutIds.join(","), snap.mergedLayout) : "";
  let anchor: Element | null = themeEl;

  if (layoutCss) {
    const layoutEl = ensureStyleElement("data-etude-plugin-layout", "merged", anchor);
    if (layoutEl.textContent !== layoutCss) layoutEl.textContent = layoutCss;
    anchor = layoutEl;
  } else {
    for (const el of document.head.querySelectorAll("style[data-etude-plugin-layout]")) el.remove();
  }

  const activeStyleIds = new Set<string>();
  const sortedIds = [...entries.keys()].sort();
  for (const id of sortedIds) {
    const e = entries.get(id)!;
    const raw = [e.manifestCss, e.runtimeCss].filter(Boolean).join("\n");
    if (!raw) continue;
    // Defense-in-depth re-sanitization right before writing into the host document.
    const { css } = sanitizePluginCss(raw);
    if (!css) continue;
    activeStyleIds.add(id);
    const el = ensureStyleElement("data-etude-plugin-style", id, anchor);
    if (el.textContent !== css) el.textContent = css;
    anchor = el;
  }

  for (const el of document.head.querySelectorAll<HTMLStyleElement>("style[data-etude-plugin-style]")) {
    const id = el.getAttribute("data-etude-plugin-style") ?? "";
    if (!activeStyleIds.has(id)) el.remove();
  }
}

function commit(notifyDomEvent = true) {
  cachedSnapshot = buildSnapshot();
  applyPluginUiToDom(cachedSnapshot);
  for (const fn of subs) fn();
  if (notifyDomEvent && typeof window !== "undefined") {
    window.dispatchEvent(new Event(PLUGIN_UI_CHANGED_EVENT));
  }
}

const subscribe = (fn: () => void) => {
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
};

export function usePluginUiState(): PluginUiSnapshot {
  return useSyncExternalStore(subscribe, () => cachedSnapshot);
}

export function getPluginUiSnapshot(): PluginUiSnapshot {
  return cachedSnapshot;
}

export function isPluginSafeMode(): boolean {
  return safeMode;
}

export function setPluginSafeMode(on: boolean) {
  const next = Boolean(on);
  if (safeMode === next) return;
  safeMode = next;
  try {
    if (next) localStorage.setItem(SAFE_MODE_KEY, "1");
    else localStorage.removeItem(SAFE_MODE_KEY);
  } catch {}
  commit();
}

export function togglePluginSafeMode(): boolean {
  setPluginSafeMode(!safeMode);
  return safeMode;
}

export function setPluginHomeScreen(target: PluginHomeScreenOptIn | null) {
  homeScreen = target ? { pluginId: target.pluginId, screenId: target.screenId } : null;
  try {
    if (homeScreen) localStorage.setItem(HOME_SCREEN_KEY, JSON.stringify(homeScreen));
    else localStorage.removeItem(HOME_SCREEN_KEY);
  } catch {}
  commit(false);
}

export function setPluginManifestStyle(pluginId: string, rawCss: string) {
  const { css, warnings } = rawCss ? sanitizePluginCss(rawCss) : { css: "", warnings: [] };
  const e = getOrCreate(pluginId);
  if (e.manifestCss === css && warnings.length === 0) return;
  e.manifestCss = css;
  if (warnings.length > 0) e.cssWarnings = [...new Set([...warnings, ...e.cssWarnings])];
  commit();
}

export function setPluginRuntimeStyle(pluginId: string, rawCss: string): { css: string; warnings: string[] } {
  const res = rawCss ? sanitizePluginCss(rawCss) : { css: "", warnings: [] };
  const e = getOrCreate(pluginId);
  e.runtimeCss = res.css;
  e.cssWarnings = res.warnings;
  commit();
  return res;
}

export function clearPluginRuntimeStyle(pluginId: string) {
  const e = entries.get(pluginId);
  if (!e || (!e.runtimeCss && e.cssWarnings.length === 0)) return;
  e.runtimeCss = "";
  e.cssWarnings = [];
  commit();
}

export function getPluginRuntimeStyle(pluginId: string): string {
  return entries.get(pluginId)?.runtimeCss ?? "";
}

export function setPluginManifestLayout(pluginId: string, input: PluginLayoutConfig | null) {
  const e = getOrCreate(pluginId);
  if (!input) {
    if (!e.manifestLayout) return;
    e.manifestLayout = null;
    commit();
    return;
  }
  const { layout, warnings } = sanitizePluginLayout(input);
  e.manifestLayout = hasLayoutOverrides(layout) ? layout : null;
  if (warnings.length > 0) e.layoutWarnings = [...new Set([...warnings, ...e.layoutWarnings])];
  commit();
}

export function setPluginRuntimeLayout(pluginId: string, input: unknown): { layout: PluginLayoutConfig; warnings: string[] } {
  const res = sanitizePluginLayout(input);
  const e = getOrCreate(pluginId);
  e.runtimeLayout = hasLayoutOverrides(res.layout) ? res.layout : null;
  e.layoutWarnings = res.warnings;
  commit();
  return res;
}

export function clearPluginRuntimeLayout(pluginId: string) {
  const e = entries.get(pluginId);
  if (!e || (!e.runtimeLayout && e.layoutWarnings.length === 0)) return;
  e.runtimeLayout = null;
  e.layoutWarnings = [];
  commit();
}

export function getPluginRuntimeLayout(pluginId: string): PluginLayoutConfig {
  return entries.get(pluginId)?.runtimeLayout ?? {};
}

export function setPluginScreens(pluginId: string, screens: PluginScreenMeta[]) {
  const e = getOrCreate(pluginId);
  e.screens = screens;
  commit(false);
}

export function getPluginScreenTitle(pluginId: string, screenId: string): string | null {
  const found = entries.get(pluginId)?.screens.find((s) => s.id === screenId);
  return found?.title ?? null;
}

/** Removes UI overrides for plugins that are disabled, uninstalled, or had permissions revoked. */
export function prunePluginUi(enabledPlugins: { id: string; granted: string[] }[]) {
  const byId = new Map(enabledPlugins.map((p) => [p.id, new Set(p.granted)]));
  let changed = false;

  for (const [id, e] of [...entries.entries()]) {
    const perms = byId.get(id);
    if (!perms) {
      entries.delete(id);
      changed = true;
      continue;
    }
    if (!perms.has("ui.style") && (e.manifestCss || e.runtimeCss || e.cssWarnings.length > 0)) {
      e.manifestCss = "";
      e.runtimeCss = "";
      e.cssWarnings = [];
      changed = true;
    }
    if (!perms.has("ui.layout") && (e.manifestLayout || e.runtimeLayout || e.layoutWarnings.length > 0)) {
      e.manifestLayout = null;
      e.runtimeLayout = null;
      e.layoutWarnings = [];
      changed = true;
    }
    if (!perms.has("ui.screen") && e.screens.length > 0) {
      e.screens = [];
      changed = true;
    }
  }

  if (changed) commit();
}

/** Clears every plugin's runtime CSS & layout overrides and home-screen opt-in, notifying controllers. */
export function resetAllPluginUi() {
  for (const e of entries.values()) {
    e.runtimeCss = "";
    e.cssWarnings = [];
    e.runtimeLayout = null;
    e.layoutWarnings = [];
  }
  homeScreen = null;
  try {
    localStorage.removeItem(HOME_SCREEN_KEY);
  } catch {}
  commit();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(PLUGIN_UI_RESET_EVENT));
  }
}

/** Registers a mounted `/plugin/:id/:screen` iframe with the central PluginHost RPC bridge. */
export function registerPluginScreenFrame(pluginId: string, frame: HTMLIFrameElement): () => void {
  let set = screenFrames.get(pluginId);
  if (!set) {
    set = new Set();
    screenFrames.set(pluginId, set);
  }
  set.add(frame);
  return () => {
    const cur = screenFrames.get(pluginId);
    if (!cur) return;
    cur.delete(frame);
    if (cur.size === 0) screenFrames.delete(pluginId);
  };
}

export function isPluginScreenWindow(pluginId: string, source: MessageEventSource | null): boolean {
  if (!source) return false;
  const set = screenFrames.get(pluginId);
  if (!set) return false;
  for (const frame of set) {
    if (frame.contentWindow === source) return true;
  }
  return false;
}

export function allPluginScreenFrames(): Array<{ pluginId: string; frame: HTMLIFrameElement }> {
  const out: Array<{ pluginId: string; frame: HTMLIFrameElement }> = [];
  for (const [pluginId, set] of screenFrames) {
    for (const frame of set) out.push({ pluginId, frame });
  }
  return out;
}
