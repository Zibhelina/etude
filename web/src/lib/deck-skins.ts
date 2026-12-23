// The catalogue is also used outside Vite, where bundled asset URLs are unavailable.
const files = import.meta.env
  ? import.meta.glob<string>("../assets/deck-skins/*.webp", { eager: true, query: "?url", import: "default" })
  : {};

export const DECK_SKINS = {
  editorial: [
    "editorial-sea-bridge",
    "editorial-dawn-ridge",
    "editorial-emerald-meadow",
    "editorial-dusk-snow",
    "editorial-alpine-twilight",
    "editorial-nordic-cottage",
    "editorial-cerulean-gulls",
    "editorial-faceted-peak",
    "editorial-clock-sea",
    "editorial-paper-planes",
    "editorial-moon-bowl",
  ] as const,
  winter: [
    "winter-frosted-engraving",
    "winter-frost-crane",
    "winter-crimson-prism",
    "winter-crimson-crest",
    "winter-cryo-core",
    "winter-liquid-chrome",
    "winter-frostfire",
    "winter-icecrown",
  ] as const,
  mythic: [
    "mythic-event-horizon",
    "mythic-neon-ronin",
    "mythic-solar-eclipse",
    "mythic-void-nexus",
    "mythic-overdrive-core",
    "mythic-jade-dragon",
    "mythic-prism-wave",
    "mythic-astral-oru",
  ] as const,
  engraved: ["engraved-astronomy", "engraved-botany", "engraved-mathematics", "engraved-computing", "engraved-music", "engraved-literature", "engraved-chemistry", "engraved-cartography", "engraved-architecture", "engraved-strategy", "engraved-navigation", "engraved-origami"],
  subjects: ["physics", "mathematics", "computer-science", "engineering", "chemistry", "medicine", "languages", "japanese", "music", "history", "philosophy-law", "chess"],
  collectibles: ["crane-moon", "cathedral-owl", "night-herbarium", "kintsugi-dragon", "arcane-relic", "astral-lighthouse", "vector-core", "obsidian-prism"],
};

export type WinterSkinId = typeof DECK_SKINS.winter[number];
export type WinterSkinFxKind = "frost-etch" | "crystal" | "scarlet" | "crimson" | "cryo" | "chrome" | "frostfire" | "icecrown";

export interface WinterSkinFxSpec {
  kind: WinterSkinFxKind;
  fxX: number;
  fxY: number;
  accent: string;
  sheen: string;
  rim: string;
  particles: [string, string, string];
}

export type MythicSkinId = typeof DECK_SKINS.mythic[number];
export type MythicSkinFxKind = "singularity" | "cyber" | "eclipse" | "void" | "reactor" | "jade" | "synth" | "astral";
export type AnimatedSkinId = WinterSkinId | MythicSkinId;
export type AnimatedSkinFxKind = WinterSkinFxKind | MythicSkinFxKind;
type WinterEdition = WinterSkinFxSpec & { edition: "winter" };
type MythicEdition = Omit<WinterSkinFxSpec, "kind"> & { edition: "mythic"; kind: MythicSkinFxKind };
export type AnimatedSkinFxSpec = WinterEdition | MythicEdition;

export const WINTER_SKIN_FX: Record<WinterSkinId, WinterEdition> = {
  "winter-frosted-engraving": {
    edition: "winter", kind: "frost-etch", fxX: 50, fxY: 47, accent: "#b2d9ff", sheen: "#e5f5ff", rim: "#d5eaff",
    particles: ["#ecfbff", "#afdaff", "#ffffff"],
  },
  "winter-frost-crane": {
    edition: "winter", kind: "crystal", fxX: 50, fxY: 48, accent: "#65cbff", sheen: "#b899ff", rim: "#c7ecff",
    particles: ["#8cf5ff", "#b29aff", "#f1fbff"],
  },
  "winter-crimson-prism": {
    edition: "winter", kind: "scarlet", fxX: 50, fxY: 49, accent: "#ff0528", sheen: "#d4e6ff", rim: "#ff3b50",
    particles: ["#ff5264", "#e0f3ff", "#ffffff"],
  },
  "winter-crimson-crest": {
    edition: "winter", kind: "crimson", fxX: 50, fxY: 49, accent: "#ff3b5c", sheen: "#ffd875", rim: "#ffdf91",
    particles: ["#ffe599", "#ff5e7e", "#ffffff"],
  },
  "winter-cryo-core": {
    edition: "winter", kind: "cryo", fxX: 50, fxY: 48, accent: "#24deff", sheen: "#c1faff", rim: "#6aeaff",
    particles: ["#96fbff", "#ffffff", "#57dfff"],
  },
  "winter-liquid-chrome": {
    edition: "winter", kind: "chrome", fxX: 50, fxY: 49, accent: "#56edff", sheen: "#ad71ff", rim: "#ede6ff",
    particles: ["#ffffff", "#dfbaff", "#85ffd8"],
  },
  "winter-frostfire": {
    edition: "winter", kind: "frostfire", fxX: 50, fxY: 47, accent: "#22bcff", sheen: "#b1faff", rim: "#ff913b",
    particles: ["#ff7826", "#ffe491", "#ff4314"],
  },
  "winter-icecrown": {
    edition: "winter", kind: "icecrown", fxX: 50, fxY: 50, accent: "#00cfff", sheen: "#94f4ff", rim: "#528bcb",
    particles: ["#55dfff", "#e7fcff", "#609fff"],
  },
};

export const MYTHIC_SKIN_FX: Record<MythicSkinId, MythicEdition> = {
  "mythic-event-horizon": {
    edition: "mythic", kind: "singularity", fxX: 50, fxY: 50, accent: "#ffab62", sheen: "#ffda9c", rim: "#ffe2a8",
    particles: ["#ffcb8a", "#fff7dc", "#ff9959"],
  },
  "mythic-neon-ronin": {
    edition: "mythic", kind: "cyber", fxX: 50, fxY: 49, accent: "#3dffb4", sheen: "#ff2d8b", rim: "#79ffcd",
    particles: ["#3dffb4", "#ff2d8b", "#cdfff6"],
  },
  "mythic-solar-eclipse": {
    edition: "mythic", kind: "eclipse", fxX: 50, fxY: 50, accent: "#ff921e", sheen: "#ffca58", rim: "#ffdd89",
    particles: ["#fff3a7", "#ffb336", "#fffce5"],
  },
  "mythic-void-nexus": {
    edition: "mythic", kind: "void", fxX: 50, fxY: 50, accent: "#b047ff", sheen: "#ff68ed", rim: "#d2a1ff",
    particles: ["#ce81ff", "#faacff", "#f5dbff"],
  },
  "mythic-overdrive-core": {
    edition: "mythic", kind: "reactor", fxX: 50, fxY: 50, accent: "#ff751a", sheen: "#ffb442", rim: "#ff9946",
    particles: ["#ff9c32", "#ffe077", "#fff6c6"],
  },
  "mythic-jade-dragon": {
    edition: "mythic", kind: "jade", fxX: 50, fxY: 50, accent: "#31ffa9", sheen: "#ffcf64", rim: "#90ffcf",
    particles: ["#67ffbf", "#fff1a7", "#ccffed"],
  },
  "mythic-prism-wave": {
    edition: "mythic", kind: "synth", fxX: 50, fxY: 49, accent: "#49faff", sheen: "#ff57cb", rim: "#b7dfff",
    particles: ["#5dfaff", "#ff6cdd", "#dbbcff"],
  },
  "mythic-astral-oru": {
    edition: "mythic", kind: "astral", fxX: 50, fxY: 52, accent: "#ffc964", sheen: "#8374ff", rim: "#ffe1a1",
    particles: ["#ffdb87", "#fff5cb", "#bbb2ff"],
  },
};

export const ANIMATED_SKIN_FX = { ...WINTER_SKIN_FX, ...MYTHIC_SKIN_FX };

/** Accept catalogue IDs and the serialized skin references stored on decks. */
function catalogueId(value?: string | null) {
  if (typeof value !== "string") return;
  return value.startsWith("skin:") ? value.slice(5) : value;
}

export function animatedSkinId(value?: string | null): AnimatedSkinId | undefined {
  return winterSkinId(value) ?? mythicSkinId(value);
}

export function getAnimatedSkinFx(value?: string | null): AnimatedSkinFxSpec | undefined {
  const id = animatedSkinId(value);
  return id && ANIMATED_SKIN_FX[id];
}

export function isAnimatedSkin(value?: string | null): boolean {
  return animatedSkinId(value) !== undefined;
}

export function mythicSkinId(value?: string | null): MythicSkinId | undefined {
  const id = catalogueId(value);
  return DECK_SKINS.mythic.find((entry) => entry === id);
}

export function isMythicSkin(value?: string | null): boolean {
  return mythicSkinId(value) !== undefined;
}

export function winterSkinId(value?: string | null): WinterSkinId | undefined {
  const id = catalogueId(value);
  return DECK_SKINS.winter.find((entry) => entry === id);
}

export function getWinterSkinFx(value?: string | null): WinterSkinFxSpec | undefined {
  const id = winterSkinId(value);
  return id && WINTER_SKIN_FX[id];
}

export function isWinterSkin(value?: string | null): boolean {
  return winterSkinId(value) !== undefined;
}

/** Unknown catalogue entries from a newer client fall back to the automatic card. */
export function skinUrl(value?: string | null): string | undefined {
  if (!value || typeof value !== "string") return;
  if (value.startsWith("skin:")) return files[`../assets/deck-skins/${value.slice(5)}.webp`];
  if (/^media:files\/[0-9a-f]{64}\.(?:png|jpg|gif|webp|avif|svg|bmp)$/.test(value)) return `/media/${value.slice(6)}`;
}

/** Deterministic curated editorial skin fallback for decks or pinned cards without a custom cover. */
export function defaultEditorialSkin(seed: string): string {
  const list = DECK_SKINS.editorial;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `skin:${list[Math.abs(hash) % list.length]}`;
}
