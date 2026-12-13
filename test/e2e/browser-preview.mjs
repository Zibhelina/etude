// Snapshot the build so another build cannot remove lazy chunks mid-run.
import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { preview } from "vite";

// waitForFunction can accept the promise itself as truthy on its first poll.
// Always wait for the actual async result before closing a page or reloading.
export async function waitForResult(page, check, arg, description) {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    if (await page.evaluate(check, arg)) return;
    await delay(100);
  }
  throw new Error("Timed out waiting for " + description);
}

export async function browserPreview(build = "dist-browser", base = "/", middleware) {
  if (!existsSync(join(build, "index.html"))) throw new Error("Run npm run build:browser first");
  const dir = mkdtempSync(join(tmpdir(), "etude-wasm-"));
  const clean = () => rmSync(dir, { recursive: true, force: true });
  try {
    cpSync(build, dir, { recursive: true });
    const plugins = middleware ? [{
      name: "test-deployment",
      configurePreviewServer(server) { server.middlewares.use(middleware); },
    }] : [];
    const server = await preview({ configFile: false, plugins, base, build: { outDir: dir }, preview: { host: "127.0.0.1", port: 0 } });
    return {
      origin: new URL(server.resolvedUrls.local[0]).origin,
      close: async () => {
        try { await server.close(); } finally { clean(); }
      },
    };
  } catch (error) {
    clean();
    throw error;
  }
}
