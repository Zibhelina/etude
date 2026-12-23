import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const EN_LOCALE_PATH = fileURLToPath(new URL("../i18n/locales/en.json", import.meta.url));

// Keys referenced outside the lazy database editor stay in the initial English catalog.
const SHELL_DATABASE_KEYS = new Set([
  "notes.database.filter",
  "notes.database.retry",
  "notes.database.month",
  "notes.database.dragToReorder",
  "notes.database.copy",
  "notes.database.copied",
  "notes.database.copyLink",
  "notes.database.gallery",
  "notes.database.unavailable",
  "notes.database.turnIntoInline",
  "notes.database.openDatabase",
  "notes.database.inlineDatabase",
  "notes.database.fullDatabase",
  "notes.database.tableView",
  "notes.database.boardView",
  "notes.database.listView",
  "notes.database.galleryView",
  "notes.database.calendarView",
  "notes.database.timelineView",
  "notes.database.chartView",
  "notes.database.formView",
  "notes.database.feedView",
  "notes.database.untitled",
  "notes.database.open",
  "notes.database.add",
  "notes.database.create",
]);

function isLazyDatabaseKey(key: string): boolean {
  if (!key.startsWith("notes.database.")) return false;
  if (SHELL_DATABASE_KEYS.has(key)) return false;
  return true;
}

/** Splits lazy `notes.database.*` English strings out of the initial locale bundle into `database-locale.ts`. */
export function enDatabaseLocaleSplit(): Plugin {
  return {
    name: "etude-en-database-locale-split",
    enforce: "pre",
    transform(code, id) {
      const clean = id.split("?")[0].replaceAll("\\", "/");
      if (clean.endsWith("/web/src/lib/database-locale.ts")) {
        this.addWatchFile(EN_LOCALE_PATH);
        const catalog = JSON.parse(readFileSync(EN_LOCALE_PATH, "utf8")) as Record<string, unknown>;
        const lazy: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(catalog)) {
          if (isLazyDatabaseKey(key)) lazy[key] = value;
        }
        return `import { registerEnCatalog } from "@/lib/i18n";\nregisterEnCatalog(${JSON.stringify(lazy)});\n`;
      }
      if (!clean.endsWith("/i18n/locales/en.json")) return;
      const catalog = JSON.parse(code) as Record<string, unknown>;
      for (const key of Object.keys(catalog)) {
        if (isLazyDatabaseKey(key)) delete catalog[key];
      }
      return JSON.stringify(catalog);
    },
  };
}
