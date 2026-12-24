import type { CodeSplittingGroup } from "rolldown";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { excalidrawLocalFonts } from "./vite-excalidraw.ts";
import { enDatabaseLocaleSplit } from "./vite-locale-split.ts";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

const api = `http://127.0.0.1:${process.env.ETUDE_PORT ?? 4610}`;

export const appChunkGroups: CodeSplittingGroup[] = [
  {
    name: "vendor-react",
    tags: ["$initial"],
    test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
    priority: 40,
  },
  {
    name: "locale-en",
    tags: ["$initial"],
    test: /[\\/]i18n[\\/]locales[\\/]/,
    priority: 35,
  },
  {
    name: "vendor-radix",
    tags: ["$initial"],
    test: /[\\/]node_modules[\\/](radix-ui|@radix-ui|@floating-ui)[\\/]/,
    priority: 30,
  },
  {
    name: "vendor-icons",
    tags: ["$initial"],
    test: /[\\/]node_modules[\\/]lucide-react[\\/]/,
    priority: 25,
  },
  {
    name: "vendor",
    tags: ["$initial"],
    test: /[\\/]node_modules[\\/]/,
    priority: 20,
  },
  {
    name: "app-shell",
    tags: ["$initial"],
    test: /[\\/](?:web[\\/]src[\\/](?!main\.tsx$)|src[\\/]core[\\/])/,
    priority: 10,
  },
];

/** Deck icons stay files: inlined, the small ones alone added 79 KB to the first script. Everything else keeps Vite's rule. */
export const inlineAsset = (file: string) => (/[\\/]assets[\\/]deck-icons[\\/]/.test(file) ? false : undefined);

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  define: { __ETUDE_BROWSER__: "false" },
  plugins: [excalidrawLocalFonts(), enDatabaseLocaleSplit(), react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    port: 4611,
    proxy: { "/api": { target: api, ws: true }, "/frame": api, "/runtime": api, "/media": api, "/type-assets": api },
  },
  build: {
    outDir: "dist",
    assetsInlineLimit: inlineAsset,
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: appChunkGroups,
        },
      },
    },
  },
});
