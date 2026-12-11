import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { excalidrawLocalFonts } from "./vite-excalidraw.ts";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

const api = `http://127.0.0.1:${process.env.ETUDE_PORT ?? 4610}`;

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [excalidrawLocalFonts(), react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    port: 4611,
    proxy: { "/api": { target: api, ws: true }, "/frame": api, "/runtime": api, "/media": api, "/type-assets": api },
  },
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 1500 },
});
