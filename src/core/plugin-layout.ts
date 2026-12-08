// Pure, zero-dependency declarative layout schema, validator, and CSS generator for `ui.layout` plugins.
// Shared between Node core (`src/core/plugins.ts`) and the web host (`web/src/lib/plugin-ui.ts`).

export const SIDEBAR_WIDTH_MIN = 180;
export const SIDEBAR_WIDTH_MAX = 360;
export const MAX_LAYOUT_TOKENS = 64;
const MAX_FONT_CHARS = 160;
const MAX_TOKEN_VALUE_CHARS = 160;

export const ALLOWED_NAV_ROUTES = [
  "/",
  "/notes",
  "/agents",
  "/browse",
  "/stats",
  "/agenda",
  "/archive",
  "/types",
  "/market",
] as const;

const ALLOWED_NAV_SET = new Set<string>(ALLOWED_NAV_ROUTES);
const SIDEBAR_POSITIONS = new Set(["left", "right", "hidden"]);
const DENSITIES = new Set(["compact", "comfortable", "spacious"]);
const RADII = new Set(["sharp", "default", "round", "pill"]);
const SURFACES = new Set(["default", "flat", "glass"]);
const HIDE_CHROME_KEYS = ["groupLabels", "updateBar", "profileName", "deckIcons", "tabBar"] as const;
const HIDE_CHROME_SET = new Set<string>(HIDE_CHROME_KEYS);
const KNOWN_LAYOUT_KEYS = new Set([
  "sidebarPosition",
  "sidebarWidth",
  "density",
  "radius",
  "surface",
  "fontSans",
  "fontSerif",
  "fontMono",
  "tokens",
  "hideChrome",
  "navOrder",
  "homeScreen",
]);

const TOKEN_KEY_RE = /^--[a-z0-9][a-z0-9-]{0,62}$/;
const TOKEN_VALUE_CHARS_RE = /^[A-Za-z0-9 #.,()%_/+'"-]+$/;
const UNSAFE_CSS_VALUE_RE = /(?:url|image-set|-webkit-image-set|src|expression)\s*\(|-moz-binding|behavior\s*:|@import|\/\*|\*\/|<\/?\s*style/i;
const UNQUOTED_FONT_RE = /^[A-Za-z0-9][A-Za-z0-9 _-]*$/;
const DQ_FONT_RE = /^"[A-Za-z0-9][A-Za-z0-9 _.-]*"$/;
const SQ_FONT_RE = /^'[A-Za-z0-9][A-Za-z0-9 _.-]*'$/;
const VIEW_ID_RE = /^[a-z0-9][a-z0-9_-]{0,40}$/;
const PLUGIN_ROUTE_RE = /^\/plugin\/[a-z0-9][a-z0-9-]{1,63}\/[a-z0-9][a-z0-9_-]{0,40}$/;
const TYPE_ROUTE_RE = /^\/types(?:\/[A-Za-z0-9._~%-]{1,80})?$/;
const STATIC_APP_ROUTES = new Set([
  "/",
  "/notes",
  "/agents",
  "/browse",
  "/stats",
  "/agenda",
  "/archive",
  "/types",
  "/market",
  "/settings",
  "/study",
  "/watch",
  "/deck",
  "/home",
]);

export type SidebarPosition = "left" | "right" | "hidden";
export type LayoutDensity = "compact" | "comfortable" | "spacious";
export type LayoutRadius = "sharp" | "default" | "round" | "pill";
export type LayoutSurface = "default" | "flat" | "glass";

export interface PluginLayoutHideChrome {
  groupLabels?: boolean;
  updateBar?: boolean;
  profileName?: boolean;
  deckIcons?: boolean;
  tabBar?: boolean;
}

export interface PluginLayoutHomeScreen {
  view: string;
  title?: string;
}

export interface PluginLayoutConfig {
  sidebarPosition?: SidebarPosition;
  sidebarWidth?: number;
  density?: LayoutDensity;
  radius?: LayoutRadius;
  surface?: LayoutSurface;
  fontSans?: string;
  fontSerif?: string;
  fontMono?: string;
  tokens?: Record<string, string>;
  hideChrome?: PluginLayoutHideChrome;
  navOrder?: string[];
  homeScreen?: PluginLayoutHomeScreen;
}

export interface LayoutSanitizeResult {
  layout: PluginLayoutConfig;
  warnings: string[];
}

function hasBalancedDelimiters(value: string): boolean {
  let parens = 0;
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "(") {
      parens++;
    } else if (ch === ")") {
      parens--;
      if (parens < 0) return false;
    }
  }
  return quote === null && parens === 0;
}

/** Validates a comma-separated CSS font-family stack against a strict character and quote whitelist. */
export function sanitizeFontFamily(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_FONT_CHARS) return null;
  if (/[;{}\[\]\\<>()\r\n\0]/.test(trimmed)) return null;
  if (UNSAFE_CSS_VALUE_RE.test(trimmed)) return null;
  const parts = trimmed.split(",").map((s) => s.trim());
  if (!parts.length || parts.some((p) => !p)) return null;
  for (const part of parts) {
    if (!UNQUOTED_FONT_RE.test(part) && !DQ_FONT_RE.test(part) && !SQ_FONT_RE.test(part)) {
      return null;
    }
  }
  return parts.join(", ");
}

/** Validates a CSS custom property value (no URLs, braces, semicolons, expressions, or escapes). */
export function sanitizeTokenValue(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_TOKEN_VALUE_CHARS) return null;
  if (/[;{}\[\]\\<>\r\n\0]/.test(trimmed)) return null;
  if (!TOKEN_VALUE_CHARS_RE.test(trimmed)) return null;
  if (UNSAFE_CSS_VALUE_RE.test(trimmed)) return null;
  if (!hasBalancedDelimiters(trimmed)) return null;
  return trimmed;
}

/** Checks whether a route passed to `etude.ui.navigate()` targets an allowlisted in-app path. */
export function isAllowedPluginRoute(route: unknown): route is string {
  if (typeof route !== "string") return false;
  const s = route.trim();
  if (!s.startsWith("/") || s.startsWith("//") || s.length > 512) return false;
  if (/[\r\n\0\\]/.test(s)) return false;
  let parsed: URL;
  try {
    parsed = new URL(s, "https://etude.local");
  } catch {
    return false;
  }
  if (parsed.origin !== "https://etude.local") return false;
  const rawPath = s.split(/[?#]/, 1)[0];
  if (rawPath.includes("..")) return false;
  const p = parsed.pathname;
  return STATIC_APP_ROUTES.has(p) || TYPE_ROUTE_RE.test(p) || PLUGIN_ROUTE_RE.test(p);
}

/** Validates and normalizes an untrusted layout override object. */
export function sanitizePluginLayout(input: unknown): LayoutSanitizeResult {
  const warnings: string[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { layout: {}, warnings: ["layout must be a plain object"] };
  }
  const src = input as Record<string, unknown>;
  const layout: PluginLayoutConfig = {};

  for (const key of Object.keys(src)) {
    if (!KNOWN_LAYOUT_KEYS.has(key)) {
      warnings.push(`unknown layout field "${key}" ignored`);
    }
  }

  if (src.sidebarPosition !== undefined) {
    if (typeof src.sidebarPosition === "string" && SIDEBAR_POSITIONS.has(src.sidebarPosition)) {
      layout.sidebarPosition = src.sidebarPosition as SidebarPosition;
    } else {
      warnings.push(`invalid sidebarPosition "${String(src.sidebarPosition)}"`);
    }
  }

  if (src.sidebarWidth !== undefined) {
    if (typeof src.sidebarWidth === "number" && Number.isFinite(src.sidebarWidth)) {
      const rounded = Math.round(src.sidebarWidth);
      const clamped = Math.max(SIDEBAR_WIDTH_MIN, Math.min(SIDEBAR_WIDTH_MAX, rounded));
      if (clamped !== rounded) {
        warnings.push(`sidebarWidth ${rounded} clamped to ${clamped} (${SIDEBAR_WIDTH_MIN}..${SIDEBAR_WIDTH_MAX})`);
      }
      layout.sidebarWidth = clamped;
    } else {
      warnings.push("sidebarWidth must be a finite number");
    }
  }

  if (src.density !== undefined) {
    if (typeof src.density === "string" && DENSITIES.has(src.density)) {
      layout.density = src.density as LayoutDensity;
    } else {
      warnings.push(`invalid density "${String(src.density)}"`);
    }
  }

  if (src.radius !== undefined) {
    if (typeof src.radius === "string" && RADII.has(src.radius)) {
      layout.radius = src.radius as LayoutRadius;
    } else {
      warnings.push(`invalid radius "${String(src.radius)}"`);
    }
  }

  if (src.surface !== undefined) {
    if (typeof src.surface === "string" && SURFACES.has(src.surface)) {
      layout.surface = src.surface as LayoutSurface;
    } else {
      warnings.push(`invalid surface "${String(src.surface)}"`);
    }
  }

  for (const field of ["fontSans", "fontSerif", "fontMono"] as const) {
    if (src[field] === undefined) continue;
    const clean = sanitizeFontFamily(src[field]);
    if (clean) layout[field] = clean;
    else warnings.push(`rejected unsafe or invalid ${field}`);
  }

  if (src.tokens !== undefined) {
    if (!src.tokens || typeof src.tokens !== "object" || Array.isArray(src.tokens)) {
      warnings.push("tokens must be an object mapping --token names to safe CSS values");
    } else {
      const tokens: Record<string, string> = {};
      let count = 0;
      let overflowed = false;
      for (const [k, v] of Object.entries(src.tokens as Record<string, unknown>)) {
        if (!TOKEN_KEY_RE.test(k)) {
          warnings.push(`rejected invalid token key "${k}"`);
          continue;
        }
        const cleanVal = sanitizeTokenValue(v);
        if (!cleanVal) {
          warnings.push(`rejected unsafe value for token "${k}"`);
          continue;
        }
        if (count >= MAX_LAYOUT_TOKENS) {
          overflowed = true;
          continue;
        }
        tokens[k] = cleanVal;
        count++;
      }
      if (overflowed) warnings.push(`tokens capped at max ${MAX_LAYOUT_TOKENS} entries`);
      if (count > 0) layout.tokens = tokens;
    }
  }

  if (src.hideChrome !== undefined) {
    if (!src.hideChrome || typeof src.hideChrome !== "object" || Array.isArray(src.hideChrome)) {
      warnings.push("hideChrome must be an object of booleans");
    } else {
      const hc: PluginLayoutHideChrome = {};
      for (const [k, v] of Object.entries(src.hideChrome as Record<string, unknown>)) {
        if (!HIDE_CHROME_SET.has(k)) {
          warnings.push(`unknown hideChrome flag "${k}" ignored`);
          continue;
        }
        if (typeof v !== "boolean") {
          warnings.push(`hideChrome.${k} must be a boolean`);
          continue;
        }
        hc[k as keyof PluginLayoutHideChrome] = v;
      }
      if (Object.keys(hc).length > 0) layout.hideChrome = hc;
    }
  }

  if (src.navOrder !== undefined) {
    if (!Array.isArray(src.navOrder)) {
      warnings.push("navOrder must be an array of built-in routes");
    } else {
      const seen = new Set<string>();
      const clean: string[] = [];
      for (const item of src.navOrder) {
        if (typeof item !== "string" || !ALLOWED_NAV_SET.has(item)) {
          warnings.push(`disallowed navOrder route "${String(item)}"`);
          continue;
        }
        if (seen.has(item)) continue;
        seen.add(item);
        clean.push(item);
      }
      if (clean.length > 0) layout.navOrder = clean;
    }
  }

  if (src.homeScreen !== undefined) {
    if (!src.homeScreen || typeof src.homeScreen !== "object" || Array.isArray(src.homeScreen)) {
      warnings.push("homeScreen must be an object { view, title? }");
    } else {
      const hs = src.homeScreen as Record<string, unknown>;
      if (typeof hs.view !== "string" || !VIEW_ID_RE.test(hs.view)) {
        warnings.push(`invalid homeScreen.view "${String(hs.view)}"`);
      } else {
        const entry: PluginLayoutHomeScreen = { view: hs.view };
        if (hs.title !== undefined) {
          if (typeof hs.title === "string" && hs.title.trim()) {
            entry.title = hs.title.trim().slice(0, 64);
          } else {
            warnings.push("homeScreen.title must be a non-empty string");
          }
        }
        layout.homeScreen = entry;
      }
    }
  }

  return { layout, warnings };
}

/** True when a layout config sets at least one visual or structural property. */
export function hasLayoutOverrides(layout: PluginLayoutConfig): boolean {
  return Boolean(
    layout.sidebarPosition ||
      layout.sidebarWidth !== undefined ||
      layout.density ||
      layout.radius ||
      layout.surface ||
      layout.fontSans ||
      layout.fontSerif ||
      layout.fontMono ||
      (layout.tokens && Object.keys(layout.tokens).length > 0) ||
      (layout.hideChrome && Object.values(layout.hideChrome).some(Boolean)) ||
      (layout.navOrder && layout.navOrder.length > 0) ||
      layout.homeScreen,
  );
}

/** Deterministically merges an ordered list of layouts (later entries win). */
export function mergePluginLayouts(layouts: PluginLayoutConfig[]): PluginLayoutConfig {
  const merged: PluginLayoutConfig = {};
  for (const l of layouts) {
    if (l.sidebarPosition !== undefined) merged.sidebarPosition = l.sidebarPosition;
    if (l.sidebarWidth !== undefined) merged.sidebarWidth = l.sidebarWidth;
    if (l.density !== undefined) merged.density = l.density;
    if (l.radius !== undefined) merged.radius = l.radius;
    if (l.surface !== undefined) merged.surface = l.surface;
    if (l.fontSans !== undefined) merged.fontSans = l.fontSans;
    if (l.fontSerif !== undefined) merged.fontSerif = l.fontSerif;
    if (l.fontMono !== undefined) merged.fontMono = l.fontMono;
    if (l.tokens && Object.keys(l.tokens).length > 0) {
      merged.tokens = { ...(merged.tokens ?? {}), ...l.tokens };
    }
    if (l.hideChrome && Object.keys(l.hideChrome).length > 0) {
      merged.hideChrome = { ...(merged.hideChrome ?? {}), ...l.hideChrome };
    }
    if (l.navOrder && l.navOrder.length > 0) merged.navOrder = [...l.navOrder];
    if (l.homeScreen !== undefined) merged.homeScreen = { ...l.homeScreen };
  }
  return merged;
}

export const LAYOUT_DATA_ATTRS = [
  "data-etude-ui-active",
  "data-etude-ui-sidebar",
  "data-etude-ui-sidebar-width",
  "data-etude-ui-density",
  "data-etude-ui-radius",
  "data-etude-ui-surface",
  "data-etude-ui-hide-group-labels",
  "data-etude-ui-hide-update-bar",
  "data-etude-ui-hide-profile-name",
  "data-etude-ui-hide-deck-icons",
  "data-etude-ui-hide-tab-bar",
  "data-etude-ui-nav-order",
] as const;

/** Maps a validated layout config to `<html>` data attributes consumed by `plugin-ui.css`. */
export function layoutDataAttributes(layout: PluginLayoutConfig): Record<string, string> {
  const { layout: clean } = sanitizePluginLayout(layout);
  const attrs: Record<string, string> = {};
  if (!hasLayoutOverrides(clean)) return attrs;
  attrs["data-etude-ui-active"] = "1";
  if (clean.sidebarPosition && clean.sidebarPosition !== "left") {
    attrs["data-etude-ui-sidebar"] = clean.sidebarPosition;
  } else if (clean.sidebarPosition === "left") {
    attrs["data-etude-ui-sidebar"] = "left";
  }
  if (clean.sidebarWidth !== undefined) attrs["data-etude-ui-sidebar-width"] = "1";
  if (clean.density) attrs["data-etude-ui-density"] = clean.density;
  if (clean.radius) attrs["data-etude-ui-radius"] = clean.radius;
  if (clean.surface) attrs["data-etude-ui-surface"] = clean.surface;
  if (clean.hideChrome?.groupLabels) attrs["data-etude-ui-hide-group-labels"] = "1";
  if (clean.hideChrome?.updateBar) attrs["data-etude-ui-hide-update-bar"] = "1";
  if (clean.hideChrome?.profileName) attrs["data-etude-ui-hide-profile-name"] = "1";
  if (clean.hideChrome?.deckIcons) attrs["data-etude-ui-hide-deck-icons"] = "1";
  if (clean.hideChrome?.tabBar) attrs["data-etude-ui-hide-tab-bar"] = "1";
  if (clean.navOrder && clean.navOrder.length > 0) attrs["data-etude-ui-nav-order"] = "1";
  return attrs;
}

/**
 * Generates deterministic CSS variable and structural ordering rules for a plugin layout.
 * Re-sanitizes `layout` internally so unvalidated input can never emit raw CSS.
 */
export function layoutToCss(pluginId: string, layout: PluginLayoutConfig): string {
  const safeId = String(pluginId || "plugin").replace(/[^a-z0-9._-]/gi, "");
  const { layout: clean } = sanitizePluginLayout(layout);
  const vars: string[] = [];

  if (clean.sidebarWidth !== undefined) {
    vars.push(`  --etude-ui-sidebar-width: ${clean.sidebarWidth}px;`);
  }
  if (clean.fontSans) vars.push(`  --font-sans: ${clean.fontSans};`);
  if (clean.fontSerif) vars.push(`  --font-serif: ${clean.fontSerif};`);
  if (clean.fontMono) vars.push(`  --font-mono: ${clean.fontMono};`);

  if (clean.tokens) {
    for (const key of Object.keys(clean.tokens).sort()) {
      vars.push(`  ${key}: ${clean.tokens[key]};`);
    }
  }

  const blocks: string[] = [];
  if (vars.length > 0) {
    // Specificity (0,2,1) wins over #etude-theme's `html:root` (0,1,1) regardless of DOM order.
    blocks.push(`html:root[data-etude-ui-active="1"] {\n${vars.join("\n")}\n}`);
  }

  if (clean.navOrder && clean.navOrder.length > 0) {
    const navRules = [
      `html[data-etude-ui-nav-order="1"] .shell-sb [data-nav-route] { order: 99; }`,
      ...clean.navOrder.map(
        (route, idx) => `html[data-etude-ui-nav-order="1"] .shell-sb [data-nav-route="${route}"] { order: ${idx + 1}; }`,
      ),
    ];
    blocks.push(navRules.join("\n"));
  }

  if (!blocks.length) return "";
  return `/* etude-plugin-layout:${safeId} */\n${blocks.join("\n")}\n`;
}
