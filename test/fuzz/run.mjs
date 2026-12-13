import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";

assert.equal(process.execPath, "/tools/node", "Use npm run test:fuzz inside the isolated runner");
const [route, width, seconds] = process.argv.slice(2);
assert.match(route, /^(start|decks|study|browse|notes|calendar|stats|settings|types|agents|market)$/);
assert.match(width, /^(390|1440)$/);
assert.match(seconds, /^[1-9]\d*$/);
const home = process.env.ETUDE_HOME = mkdtempSync(join(tmpdir(), "collection-"));
const { Etude } = await import("../../src/core/engine.ts");
const { createApp } = await import("../../src/server/app.ts");
const { attachRealtimeWs } = await import("../../src/server/realtime.ts");

function cli(args, input) {
  return JSON.parse(execFileSync(process.execPath, ["src/cli/main.ts", ...args], { input, encoding: "utf8" }));
}
cli(["settings", "set", "onboarding.done=true", "privacy.errorReports=false", "privacy.usageStats=false"]);
const items = Array.from({ length: 8 }, (_, i) => [
  { id: `sum.${i}`, deck: "Sums", type: "basic", fields: { front: `${i} + 3`, back: String(i + 3) } },
  { id: `square.${i}`, deck: "Squares", type: "numeric", fields: { prompt: `${i}²`, answer: i ** 2 } },
]).flat();
const [report] = cli(["pack", "import", "-"], JSON.stringify({ etude: "pack/1", name: "Numbers", items }));
assert.equal(report.items.created, items.length);
const note = cli(["note", "new", "Field journal", "--md", "# Patterns\n\n**Square** numbers\n\n- [ ] Plot the sequence\n- [x] Check sums"]);
assert.ok(note.id);
const today = new Date().toISOString().slice(0, 10);
cli(["calendar", "add", "Practice", "--start", `${today}T13:00:00Z`, "--end", `${today}T13:30:00Z`]);

const e = await Etude.open(join(home, "etude.db"), { home });
const app = createApp(e, { webDist: resolve("web/dist") });
let failed = false;
const server = serve({
  hostname: "127.0.0.1", port: 4791,
  async fetch(req) {
    const path = new URL(req.url).pathname;
    // No git operations or remote catalog in the offline namespace.
    if (path === "/api/update") return Response.json({ canRestart: false });
    if (path === "/api/market") return Response.json({ entries: [], comingSoon: [], hiddenAuthors: [],
      selectedTheme: e.currentTheme().id, url: "", repo: "", generated: today });
    if (path === "/api/account/market/stats") return Response.json({ entries: {} });
    if (path === "/api/account/market") return Response.json({ entries: [], server: "" });
    const res = await app.fetch(req);
    if (path.startsWith("/api/")) {
      if (res.status >= 500 || (path === "/api/study/rate" && !res.ok)) {
        failed = true;
        console.error(res.status, req.method, path, await res.clone().text());
      } else if (res.status >= 400 || path.startsWith("/api/study/")) {
        console.log(res.status, req.method, path);
      }
    }
    return res;
  },
});
await once(server, "listening");
const detach = attachRealtimeWs(server, e);
try {
  const url = new URL(route, "http://127.0.0.1:4791/");
  if (route === "notes") url.searchParams.set("id", note.id);
  if (route === "study") url.searchParams.set("deck", "Sums");
  if (width === "390") url.searchParams.set("device", "phone");
  const child = spawn("bombadil", ["browser", "test", url.href, "test/fuzz/spec.js",
    "--headless", "--width", width, "--height", width === "390" ? "844" : "900",
    "--time-limit", `${seconds}s`, "--output-path", `/out/${route}-${width}.bin`],
    { stdio: "inherit", timeout: (Number(seconds) + 40) * 1000 });
  const [code] = await once(child, "exit");
  if (code !== 0 || failed) process.exitCode = 1;
} finally {
  detach();
  server.close();
  server.closeAllConnections();
  e.close();
}
