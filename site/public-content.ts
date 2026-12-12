import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const PUBLIC_DEMO_TYPES = ["country-map", "element", "flippy", "anatomy-3d", "de-vocab-market"] as const;
const anatomyItems = ["anat.bone.skull.temporal.locate", "anat.cv.heart.ra.name", "anat.bone.skull.sphenoid.choose", "anat.cv.heart.la.locate"];
const anatomyScenes = ["scene-bones-skull.bin", "scene-cvorg-heart.bin"];

/** Only explicitly approved free demos and their assets may enter the website. */
export function checkPublicContent(site: string) {
  const allowed = new Set<string>(PUBLIC_DEMO_TYPES);
  for (const entry of readdirSync(join(site, "decks"), { withFileTypes: true })) {
    const id = entry.name.replace(/\.json$/, "");
    if (!entry.isFile() || !entry.name.endsWith(".json") || !allowed.has(id)) throw new Error(`unapproved public demo: ${entry.name}`);
    const demo = JSON.parse(readFileSync(join(site, "decks", entry.name), "utf8"));
    if (demo.type?.id !== id) throw new Error(`public demo type mismatch: ${entry.name}`);
    if (id === "anatomy-3d") {
      const ids = new Set(demo.items?.map((item: { id: string }) => item.id));
      if (demo.type.assets || demo.items?.length !== anatomyItems.length || !anatomyItems.every(id => ids.has(id))) {
        throw new Error("Only the four anatomy demo items may ship");
      }
    }
  }
  const assets = join(site, "src/type-assets");
  if (existsSync(assets)) {
    for (const entry of readdirSync(assets, { withFileTypes: true })) {
      if (!entry.isDirectory() || !allowed.has(entry.name)) throw new Error(`unapproved public assets: ${entry.name}`);
      if (entry.name === "anatomy-3d") {
        for (const file of readdirSync(join(assets, entry.name), { withFileTypes: true })) {
          if (!file.isFile() || !anatomyScenes.includes(file.name)) throw new Error(`unapproved public assets: ${file.name}`);
        }
      }
    }
  }
}
