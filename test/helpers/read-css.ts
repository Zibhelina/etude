import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The app stylesheet's entry; its parts live in web/src/styles. */
export const APP_CSS = fileURLToPath(new URL("../../web/src/index.css", import.meta.url));

export type CssPart = { file: string; css: string };

/** A stylesheet and every local `@import "./…"` under it, in cascade order. Package and outside imports are left alone. */
export function cssParts(file = APP_CSS, seen: readonly string[] = []): CssPart[] {
  if (seen.includes(file)) throw new Error(`stylesheet imports itself: ${[...seen, file].join(" -> ")}`);
  const parts: CssPart[] = [];
  const own = readFileSync(file, "utf8").replace(/^@import "(\.\/[^"]+)";[^\S\n]*$/gm, (_line, path: string) => {
    parts.push(...cssParts(resolve(dirname(file), path), [...seen, file]));
    return "";
  });
  return [...parts, { file, css: own }];
}

/** The stylesheet as one string, with its local parts in place of their imports. */
export function readCss(file = APP_CSS): string {
  return cssParts(file).map((part) => part.css).join("\n");
}
