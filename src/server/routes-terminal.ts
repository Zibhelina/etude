import type { Hono } from "hono";
import type { Etude } from "../core/engine.ts";
import { body } from "./http.ts";
import type { AppOptions } from "./route-ctx.ts";
import { terminalAvailable, terminalInfo, terminals } from "./terminal.ts";
import type { WsServerOptions } from "./ws.ts";

const desktopOrigin = "app://etude";
const forwardingHeaders = ["forwarded", "x-forwarded-host", "x-forwarded-for", "x-forwarded-proto", "x-forwarded-port"];
const loopback = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i;
const authority = /^(?:[a-z0-9.-]+|\[[a-f0-9:.]+\])(?::\d{1,5})?$/i;
const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

export function desktopTerminalOrigin(path: string, origin: string | undefined) {
  return origin === desktopOrigin && path.startsWith("/api/terminal/");
}

// Only opt in behind a private proxy that overwrites forwarding headers.
function terminalHost(header: (name: string) => string | undefined, token?: string, method?: string) {
  const forwarded = forwardingHeaders.some((name) => header(name) !== undefined);
  if (forwarded && process.env.ETUDE_ALLOW_PROXIED_TERMINAL !== "1") return;
  const host = header("x-forwarded-host") ?? header("host");
  if (!host || !(forwarded ? authority : loopback).test(host)) return;
  const site = header("sec-fetch-site");
  if (site !== undefined && site !== "same-origin" && site !== "none") return;
  const origin = header("origin");
  // Browsers omit Origin on same-origin GET requests and send Sec-Fetch-Site: same-origin instead.
  const safeBrowserRead = forwarded && (method === "GET" || method === "HEAD") && origin === undefined && site === "same-origin";
  const proto = header("x-forwarded-proto");
  const https = forwarded && (origin === "https://" + host || (safeBrowserRead && proto !== "http"));
  if (forwarded) {
    if (safeBrowserRead) {
      if (proto !== undefined && proto !== "https" && proto !== "http") return;
    } else {
      if (!https && origin !== "http://" + host) return;
      if (proto !== undefined && proto !== (https ? "https" : "http")) return;
    }
  } else if (origin !== undefined && origin !== "http://" + host && !(token && origin === desktopOrigin)) return;

  // Compare the literal origin first, then normalize default ports like the app's write guard.
  const url = URL.parse((https ? "https://" : "http://") + host);
  if (!url || url.hostname.length > 253) return;
  if (!url.hostname.startsWith("[") && !url.hostname.split(".").every((label) => dnsLabel.test(label))) return;
  return url.host;
}

export function terminalGuard(app: Hono, e: Etude, opts: AppOptions) {
  app.use("/api/terminal/*", async (c, next) => {
    if (!terminalAvailable(e, opts.localOnly)) return c.json({ error: "Terminal unavailable" }, 404);
    const host = terminalHost((name) => c.req.header(name), opts.token, c.req.method);
    if (!host) return c.json({ error: "Forbidden" }, 403);
    // The app's Host allowlist and JSON write guard must see the same validated authority.
    if (host !== c.req.header("host")) c.req.raw.headers.set("host", host);
    c.header("Cache-Control", "no-store");
    return next();
  });
}

export function terminalRoutes(app: Hono, e: Etude, opts: AppOptions) {
  if (!terminalAvailable(e, opts.localOnly)) return;
  const pool = terminals(e);
  app.get("/api/terminal/available", (c) => c.json(terminalInfo()));
  app.get("/api/terminal/sessions", (c) => c.json({ sessions: pool.list() }));
  app.post("/api/terminal/sessions/preview", async (c) => c.json({ dryRun: true, ...pool.prepare(await body(c)) }));
  app.post("/api/terminal/sessions", async (c) => {
    const options = pool.prepare(await body(c));
    return c.json({ session: await pool.create(options) }, 201);
  });
  app.get("/api/terminal/sessions/:id", (c) => {
    const session = pool.get(c.req.param("id"));
    return session ? c.json({ session: session.info }) : c.json({ error: "Terminal not found" }, 404);
  });
  app.delete("/api/terminal/sessions/:id", async (c) => {
    await pool.remove(c.req.param("id"));
    return c.json({ ok: true });
  });
}

export { closeTerminals } from "./terminal.ts";

export function terminalWs(e: Etude, opts: AppOptions): WsServerOptions[] {
  if (!terminalAvailable(e, opts.localOnly)) return [];
  const pool = terminals(e);
  return [{
    path: "/api/terminal/ws",
    authorize({ req, url }) {
      const h = req.headers;
      if (!terminalHost((name) => h[name]?.toString(), opts.token))
        return { status: 403, message: "Forbidden" };
      if (opts.token && h.authorization !== "Bearer " + opts.token && url.searchParams.get("token") !== opts.token)
        return { status: 401, message: "Unauthorized" };
      return pool.get(url.searchParams.get("id") ?? "") ? null : { status: 404, message: "Terminal not found" };
    },
    onConnection(client, { url }) {
      pool.get(url.searchParams.get("id") ?? "")!.attach(client);
    },
  }];
}
