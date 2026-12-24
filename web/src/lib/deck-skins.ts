// The catalogue is also used outside Vite, where bundled asset URLs are unavailable.
const files = import.meta.env
  ? import.meta.glob<string>("../assets/deck-skins/*.webp", { eager: true, query: "?url", import: "default" })
  : {};

export const DECK_SKINS = {
  signature: [
    "signature-observatory",
    "signature-bust",
    "signature-camellia",
    "signature-knight",
    "signature-piano",
    "signature-citadel",
    "signature-lantern",
    "signature-oru",
    "signature-circuit",
    "signature-monolith",
    "signature-switches",
    "signature-globe",
    "signature-alpine-tower",
    "signature-canal-bridge",
    "signature-harbor-bridge",
    "signature-gondola",
    "signature-inkstone",
    "signature-glass-cube",
    "signature-terraces",
    "signature-starmap",
    "signature-prism",
    "signature-keys",
  ] as const,
  manim: [
    "manim-surface",
    "manim-fourier-pulse",
    "manim-phyllotaxis",
    "manim-knight-tour",
    "manim-square-wave",
    "manim-network-dag",
    "manim-euler-spiral",
    "manim-riemann",
    "manim-binary-tree",
    "manim-geodesic",
    "manim-syntax-tree",
    "manim-markov-chain",
    "manim-vector-field",
    "manim-lissajous",
    "manim-bezier",
    "manim-linear-map",
    "manim-neural-net",
    "manim-kepler",
    "manim-phase-space",
    "manim-overtones",
    "manim-circle-fifths",
    "manim-torus-knot",
  ] as const,
  atelier: [
    "atelier-armillary",
    "atelier-bust",
    "atelier-camellia",
    "atelier-circuit",
    "atelier-monolith",
    "atelier-plumb",
    "atelier-origami",
    "atelier-switches",
    "atelier-globe",
    "atelier-watchtower",
    "atelier-canal",
    "atelier-suspension",
    "atelier-gondola",
    "atelier-inkstone",
    "atelier-prism-cube",
    "atelier-landscape",
    "atelier-gyroscope",
    "atelier-grand-piano",
    "atelier-lantern-alley",
  ] as const,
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
  studio: [
    "night-sky",
    "botanical-atlas",
    "impressionist-harbor",
    "jazz-brass",
    "anatomical-heart",
    "walnut-knight",
    "kyoto-autumn",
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

export type SignatureSkinId = typeof DECK_SKINS.signature[number];
export type ManimSkinId = typeof DECK_SKINS.manim[number];
export type AtelierSkinId = typeof DECK_SKINS.atelier[number];
export type EditorialSkinId = typeof DECK_SKINS.editorial[number];
export type RgbTriplet = readonly [number, number, number];

export interface EditorialArtProfile {
  /** Safe negative-space center in normalized [0..1] card coordinates (S1 336/434 frame). */
  cx: number;
  cy: number;
  /** Optional vertical center override for full-bleed Deck Detail H1 hero. */
  heroCy?: number;
  /** Scale multiplier for the subject diagram inside the safe zone. */
  scale: number;
  /** Subtle horizon/water-plane perspective foreshortening (1 = flat, 0.76 = gentle isometric). */
  perspectiveY?: number;
  /** Gentle inclination angle in radians echoing dominant landscape lines. */
  tilt?: number;
  /** Ink polarity tuned to the local zone: "light" = luminous parchment; "dark" = deep pigment ink. */
  polarity: "light" | "dark";
  /** Harmonized studio palette sampled directly from the painting. */
  primaryRgb: RgbTriplet;
  accentRgb: RgbTriplet;
  secondaryRgb: RgbTriplet;
  haloRgb: RgbTriplet;
  haloAlpha: number;
  /** Painting shadow color for optical top/bottom typography scrims. */
  scrimRgb: RgbTriplet;
  /** Top/bottom luminance hints (0..1) so bright skies/fields receive clean protective contrast. */
  topLuma: number;
  botLuma: number;
}

export const EDITORIAL_ART_PROFILES: Record<EditorialSkinId, EditorialArtProfile> = {
  "editorial-cerulean-gulls": {
    cx: 0.48, cy: 0.515, heroCy: 0.49, scale: 0.80, perspectiveY: 0.78, tilt: -0.04,
    polarity: "light",
    primaryRgb: [252, 248, 240], accentRgb: [248, 214, 162], secondaryRgb: [204, 234, 250],
    haloRgb: [20, 56, 92], haloAlpha: 0.16, scrimRgb: [22, 36, 56], topLuma: 0.76, botLuma: 0.28,
  },
  "editorial-dawn-ridge": {
    cx: 0.44, cy: 0.65, heroCy: 0.54, scale: 0.78, tilt: -0.04,
    polarity: "light",
    primaryRgb: [253, 245, 237], accentRgb: [246, 192, 152], secondaryRgb: [196, 212, 244],
    haloRgb: [24, 30, 52], haloAlpha: 0.12, scrimRgb: [24, 26, 44], topLuma: 0.52, botLuma: 0.20,
  },
  "editorial-emerald-meadow": {
    cx: 0.36, cy: 0.64, heroCy: 0.54, scale: 0.74, tilt: -0.14,
    polarity: "light",
    primaryRgb: [247, 244, 232], accentRgb: [238, 212, 140], secondaryRgb: [188, 220, 196],
    haloRgb: [16, 40, 28], haloAlpha: 0.14, scrimRgb: [18, 34, 24], topLuma: 0.44, botLuma: 0.26,
  },
  "editorial-dusk-snow": {
    cx: 0.50, cy: 0.45, heroCy: 0.46, scale: 0.82,
    polarity: "light",
    primaryRgb: [252, 242, 235], accentRgb: [244, 194, 162], secondaryRgb: [198, 210, 236],
    haloRgb: [30, 34, 52], haloAlpha: 0.18, scrimRgb: [28, 28, 42], topLuma: 0.68, botLuma: 0.72,
  },
  "editorial-alpine-twilight": {
    cx: 0.50, cy: 0.48, heroCy: 0.47, scale: 0.84,
    polarity: "light",
    primaryRgb: [253, 245, 236], accentRgb: [244, 184, 148], secondaryRgb: [172, 210, 230],
    haloRgb: [18, 36, 54], haloAlpha: 0.17, scrimRgb: [16, 30, 44], topLuma: 0.34, botLuma: 0.18,
  },
  "editorial-nordic-cottage": {
    cx: 0.54, cy: 0.48, heroCy: 0.48, scale: 0.88,
    polarity: "light",
    primaryRgb: [246, 242, 234], accentRgb: [232, 128, 94], secondaryRgb: [168, 196, 218],
    haloRgb: [16, 23, 36], haloAlpha: 0.08, scrimRgb: [16, 22, 34], topLuma: 0.82, botLuma: 0.68,
  },
  "editorial-faceted-peak": {
    cx: 0.50, cy: 0.37, heroCy: 0.40, scale: 0.78,
    polarity: "dark",
    primaryRgb: [32, 40, 72], accentRgb: [178, 78, 54], secondaryRgb: [60, 88, 134],
    haloRgb: [244, 232, 240], haloAlpha: 0.14, scrimRgb: [28, 30, 52], topLuma: 0.72, botLuma: 0.28,
  },
  "editorial-clock-sea": {
    cx: 0.50, cy: 0.39, heroCy: 0.41, scale: 0.78,
    polarity: "dark",
    primaryRgb: [22, 46, 74], accentRgb: [146, 98, 48], secondaryRgb: [52, 92, 134],
    haloRgb: [212, 224, 236], haloAlpha: 0.12, scrimRgb: [22, 40, 62], topLuma: 0.74, botLuma: 0.54,
  },
  "editorial-paper-planes": {
    cx: 0.50, cy: 0.35, heroCy: 0.39, scale: 0.74,
    polarity: "light",
    primaryRgb: [252, 253, 255], accentRgb: [250, 224, 178], secondaryRgb: [204, 222, 248],
    haloRgb: [68, 88, 126], haloAlpha: 0.12, scrimRgb: [32, 44, 70], topLuma: 0.48, botLuma: 0.48,
  },
  "editorial-moon-bowl": {
    cx: 0.50, cy: 0.35, heroCy: 0.39, scale: 0.72,
    polarity: "light",
    primaryRgb: [248, 242, 238], accentRgb: [244, 188, 182], secondaryRgb: [194, 210, 232],
    haloRgb: [62, 76, 102], haloAlpha: 0.10, scrimRgb: [30, 38, 54], topLuma: 0.46, botLuma: 0.44,
  },
  "editorial-sea-bridge": {
    cx: 0.43, cy: 0.35, heroCy: 0.40, scale: 0.76, tilt: -0.16,
    polarity: "light",
    primaryRgb: [246, 252, 252], accentRgb: [248, 224, 184], secondaryRgb: [186, 236, 240],
    haloRgb: [20, 88, 108], haloAlpha: 0.14, scrimRgb: [14, 46, 60], topLuma: 0.46, botLuma: 0.78,
  },
};

export function signatureSkinId(value?: string | null): SignatureSkinId | undefined {
  const id = catalogueId(value);
  return DECK_SKINS.signature.find((entry) => entry === id);
}

export function manimSkinId(value?: string | null): ManimSkinId | undefined {
  const id = catalogueId(value);
  return DECK_SKINS.manim.find((entry) => entry === id);
}

export function editorialSkinId(value?: string | null): EditorialSkinId | undefined {
  const id = catalogueId(value);
  return DECK_SKINS.editorial.find((entry) => entry === id);
}

export function getEditorialArtProfile(value?: string | null): EditorialArtProfile | undefined {
  const id = editorialSkinId(value);
  return id && EDITORIAL_ART_PROFILES[id];
}

/** Editorial landscape skins and user-uploaded covers pair with Etudim plates;
 *  Manim mathematical art, Atelier/Studio plates, and ornate/animated catalog skins stay clean. */
export function supportsEtudimOverlay(value?: string | null): boolean {
  if (!value || typeof value !== "string") return false;
  if (editorialSkinId(value) !== undefined) return true;
  return value.startsWith("media:");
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

export type DeckSkinSlot = "card" | "square" | "banner";
export type DeckSkinBundle = Partial<Record<DeckSkinSlot, string>>;
export type DeckDetailLayoutKind = "poster" | "card" | "split";
export type DeckCoverShapeKind = "square" | "card";

export interface ResolvedSkinBundle {
  /** Effective catalogue skin ref when backed by a built-in skin (used for animated FX / labels). */
  skin: string | null;
  /** Resolved image URLs for every layout slot this bundle actually provides. */
  slots: Partial<Record<DeckSkinSlot, string>>;
  /** Detail views unlocked by this bundle (empty layouts are hidden so art never stretches). */
  availableLayouts: DeckDetailLayoutKind[];
  /** Card/Split aspect shapes unlocked by this bundle. */
  availableShapes: DeckCoverShapeKind[];
  /** True when no artwork exists for this deck (e.g., plain subdeck). */
  isPlain: boolean;
}

const MEDIA_SKIN_RE = /^media:files\/[0-9a-f]{64}\.(?:png|jpg|gif|webp|avif|svg|bmp)$/;

function catalogueFileUrl(id: string, slot: DeckSkinSlot = "card", catalogFiles: Record<string, string> = files): string | undefined {
  const suffix = slot === "card" ? "" : `--${slot}`;
  return catalogFiles[`../assets/deck-skins/${id}${suffix}.webp`];
}

/** Resolve a specific slot URL for a built-in skin ref or custom media ref. */
export function skinSlotUrl(value?: string | null, slot: DeckSkinSlot = "card", catalogFiles: Record<string, string> = files): string | undefined {
  if (!value || typeof value !== "string") return;
  if (value.startsWith("skin:")) return catalogueFileUrl(value.slice(5), slot, catalogFiles);
  if (MEDIA_SKIN_RE.test(value)) return `/media/${value.slice(6)}`;
}

/** Unknown catalogue entries from a newer client fall back to the automatic card. */
export function skinUrl(value?: string | null): string | undefined {
  return skinSlotUrl(value, "card");
}

/** Return every format URL shipped by a built-in catalogue skin bundle (`skin:<id>` or `<id>`). */
export function catalogueSkinBundle(value?: string | null, catalogFiles: Record<string, string> = files): Partial<Record<DeckSkinSlot, string>> {
  const id = catalogueId(value);
  if (!id) return {};
  const out: Partial<Record<DeckSkinSlot, string>> = {};
  for (const slot of ["card", "square", "banner"] as const) {
    const url = catalogueFileUrl(id, slot, catalogFiles);
    if (url) out[slot] = url;
  }
  return out;
}

/** Return the list of slots (`card`, `square`, `banner`) a built-in skin bundle provides. */
export function catalogueSkinSlots(value?: string | null, catalogFiles: Record<string, string> = files): DeckSkinSlot[] {
  const bundle = catalogueSkinBundle(value, catalogFiles);
  return (["card", "square", "banner"] as const).filter((slot) => Boolean(bundle[slot]));
}

/** Classify an uploaded image's natural dimensions into the layout slot it fits without ugly cropping. */
export function classifyImageAspectRatio(width: number, height: number): DeckSkinSlot {
  if (!width || !height) return "card";
  const ratio = width / height;
  if (ratio >= 1.5) return "banner";
  if (ratio >= 0.85) return "square";
  return "card";
}

/** Pick the best URL from a resolved bundle for a target frame shape (used in grids, rows, and mobile heroes). */
export function pickBundleUrl(slots: Partial<Record<DeckSkinSlot, string>>, preferred: DeckSkinSlot = "card"): string | undefined {
  if (preferred === "banner") return slots.banner ?? slots.card ?? slots.square;
  if (preferred === "square") return slots.square ?? slots.card ?? slots.banner;
  return slots.card ?? slots.square ?? slots.banner;
}

/** Resolve a deck's skin / custom skinBundle into concrete slot URLs and the exact layouts/shapes it unlocks. */
export function resolveSkinBundle(
  input: {
    skin?: string | null;
    skinBundle?: DeckSkinBundle | null;
    /** Optional deck name seed for deterministic editorial fallback when no explicit skin is set. */
    fallbackSeed?: string | null;
    /** Natural-dimension slot inferred for a legacy single `media:` upload without `skinBundle`. */
    inferredSingleSlot?: DeckSkinSlot | null;
  },
  catalogFiles: Record<string, string> = files,
): ResolvedSkinBundle {
  const slots: Partial<Record<DeckSkinSlot, string>> = {};
  let effectiveSkin: string | null = null;

  const customBundle = input.skinBundle && typeof input.skinBundle === "object" ? input.skinBundle : null;
  if (customBundle) {
    for (const slot of ["card", "square", "banner"] as const) {
      const ref = customBundle[slot];
      if (!ref) continue;
      const url = skinSlotUrl(ref, slot, catalogFiles) ?? skinSlotUrl(ref, "card", catalogFiles);
      if (url) slots[slot] = url;
    }
    if (input.skin?.startsWith("skin:") && Object.keys(slots).length) effectiveSkin = input.skin;
  }

  if (!Object.keys(slots).length && input.skin) {
    if (input.skin.startsWith("skin:")) {
      const builtIn = catalogueSkinBundle(input.skin, catalogFiles);
      Object.assign(slots, builtIn);
      if (Object.keys(builtIn).length) effectiveSkin = input.skin;
    } else if (MEDIA_SKIN_RE.test(input.skin)) {
      const url = `/media/${input.skin.slice(6)}`;
      slots[input.inferredSingleSlot ?? "card"] = url;
    }
  }

  if (!Object.keys(slots).length && input.fallbackSeed) {
    const fallbackRef = defaultEditorialSkin(input.fallbackSeed);
    const builtIn = catalogueSkinBundle(fallbackRef, catalogFiles);
    Object.assign(slots, builtIn);
  }

  const hasBanner = Boolean(slots.banner);
  const hasCard = Boolean(slots.card);
  const hasSquare = Boolean(slots.square);
  const isPlain = !hasBanner && !hasCard && !hasSquare;

  if (isPlain) {
    return {
      skin: null,
      slots,
      availableLayouts: ["poster", "card", "split"],
      availableShapes: [],
      isPlain: true,
    };
  }

  const availableLayouts: DeckDetailLayoutKind[] = [];
  if (hasBanner) availableLayouts.push("poster");
  if (hasCard || hasSquare) availableLayouts.push("card", "split");

  const availableShapes: DeckCoverShapeKind[] = [];
  if (hasSquare) availableShapes.push("square");
  if (hasCard) availableShapes.push("card");

  return {
    skin: effectiveSkin,
    slots,
    availableLayouts,
    availableShapes,
    isPlain: false,
  };
}

/** Deterministic default Etude Signature skin fallback for decks or pinned cards without a custom cover. */
export function defaultEditorialSkin(seed: string): string {
  const list = DECK_SKINS.signature;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `skin:${list[Math.abs(hash) % list.length]}`;
}

export const defaultDeckSkin = defaultEditorialSkin;

export function editorialSkinUrl(seed: string, slot: DeckSkinSlot = "card"): string | undefined {
  const ref = defaultEditorialSkin(seed);
  return skinSlotUrl(ref, slot) ?? skinSlotUrl(ref, "card");
}

export interface DeckCoverCandidate {
  name: string;
  config?: { skin?: string | null; skinBundle?: DeckSkinBundle | null } | null;
}

/** Resolve the best cover URL for a single deck (or root fallback) at a preferred frame slot. */
export function resolveSingleDeckCover(
  input: { name: string; skin?: string | null; skinBundle?: DeckSkinBundle | null },
  preferred: DeckSkinSlot = "card",
  allowEditorialFallback = true,
): string | undefined {
  const resolved = resolveSkinBundle({
    skin: input.skin,
    skinBundle: input.skinBundle,
    fallbackSeed: allowEditorialFallback ? input.name : null,
  });
  return pickBundleUrl(resolved.slots, preferred);
}

/** Resolve the effective skin reference by walking from `deckName` up through ancestor decks,
 *  falling back to the root deck's deterministic editorial skin. */
export function resolveDeckSkin(
  deckName: string | null | undefined,
  decks?: readonly DeckCoverCandidate[],
): string {
  const clean = (deckName ?? "").trim();
  if (clean && decks?.length) {
    const parts = clean.split("::");
    for (let i = parts.length; i >= 1; i--) {
      const candidate = parts.slice(0, i).join("::");
      const found = decks.find((d) => d.name === candidate);
      const bundle = found?.config?.skinBundle;
      if (bundle) {
        const ref = bundle.card ?? bundle.square ?? bundle.banner;
        if (ref && skinUrl(ref)) return ref;
      }
      const raw = found?.config?.skin;
      if (raw && skinUrl(raw)) return raw;
    }
  }
  const root = clean.split("::")[0] || "deck";
  return defaultEditorialSkin(root);
}

/** Resolve a deck cover URL by walking from `deckName` up through ancestor decks for any custom skin,
 *  falling back to the root deck's curated editorial cover so subdecks inherit their parent's artwork. */
export function resolveDeckCover(
  deckName: string | null | undefined,
  decks?: readonly DeckCoverCandidate[],
  preferred: DeckSkinSlot = "card",
): string | undefined {
  const clean = (deckName ?? "").trim();
  if (clean && decks?.length) {
    const parts = clean.split("::");
    for (let i = parts.length; i >= 1; i--) {
      const candidate = parts.slice(0, i).join("::");
      const found = decks.find((d) => d.name === candidate);
      if (found?.config?.skin || found?.config?.skinBundle) {
        const url = resolveSingleDeckCover(
          { name: candidate, skin: found.config.skin, skinBundle: found.config.skinBundle },
          preferred,
          false,
        );
        if (url) return url;
      }
    }
  }
  const root = clean.split("::")[0] || "deck";
  return editorialSkinUrl(root, preferred);
}

export type PhoneDeckHeaderStyle = "full-bleed" | "aura-stack";
const DECK_HEADER_STYLE_KEY = "etude.phone.deckHeaderStyle";

export function getPhoneDeckHeaderStyle(): PhoneDeckHeaderStyle {
  try {
    const raw = localStorage.getItem(DECK_HEADER_STYLE_KEY);
    if (raw === "aura-stack" || raw === "full-bleed") return raw;
  } catch {
    // ignore storage access errors in restricted frames
  }
  return "full-bleed";
}

export function setPhoneDeckHeaderStyle(style: PhoneDeckHeaderStyle): void {
  try {
    localStorage.setItem(DECK_HEADER_STYLE_KEY, style);
    window.dispatchEvent(new CustomEvent("etude:phone-deck-header-style", { detail: style }));
  } catch {
    // ignore
  }
}
