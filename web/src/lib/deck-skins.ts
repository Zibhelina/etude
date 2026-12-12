const files = import.meta.glob<string>("../assets/deck-skins/*.webp", { eager: true, query: "?url", import: "default" });

export const DECK_SKINS = {
  engraved: ["engraved-astronomy", "engraved-botany", "engraved-mathematics", "engraved-computing", "engraved-music", "engraved-literature", "engraved-chemistry", "engraved-cartography", "engraved-architecture", "engraved-strategy", "engraved-navigation", "engraved-origami"],
  subjects: ["physics", "mathematics", "computer-science", "engineering", "chemistry", "medicine", "languages", "japanese", "music", "history", "philosophy-law", "chess"],
  collectibles: ["crane-moon", "cathedral-owl", "night-herbarium", "kintsugi-dragon", "arcane-relic", "astral-lighthouse", "vector-core", "obsidian-prism"],
};

/** Unknown catalogue entries from a newer client fall back to the automatic card. */
export function skinUrl(value?: string | null): string | undefined {
  if (!value || typeof value !== "string") return;
  if (value.startsWith("skin:")) return files[`../assets/deck-skins/${value.slice(5)}.webp`];
  if (/^media:files\/[0-9a-f]{64}\.(?:png|jpg|gif|webp|avif|svg|bmp)$/.test(value)) return `/media/${value.slice(6)}`;
}
