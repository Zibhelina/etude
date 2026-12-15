import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Duplex } from "node:stream";
import { test, type TestContext } from "node:test";
import { agentFor } from "../src/core/agent.ts";
import { Etude } from "../src/core/engine.ts";
import { defaultDriver } from "../src/core/sql.ts";
import { createApp } from "../src/server/app.ts";
import { attachRealtimeWs } from "../src/server/realtime.ts";
import { terminals } from "../src/server/terminal.ts";

const host = "127.0.0.1:4610";
const local = { host, origin: "http://" + host };
const external = "demo.tail.ts.net:10006";
const proxy = { host, "x-forwarded-host": external, origin: "https://" + external, "sec-fetch-site": "same-origin" };
type RequestHeaders = Record<string, string>;

async function fixture(t: TestContext, optIn?: string, token?: string, localOnly = true) {
  const home = mkdtempSync(join(tmpdir(), "etude-terminal-access-"));
  const previous = process.env.ETUDE_ALLOW_PROXIED_TERMINAL;
  const previousHome = process.env.HOME;
  process.env.HOME = home;
  if (optIn === undefined) delete process.env.ETUDE_ALLOW_PROXIED_TERMINAL;
  else process.env.ETUDE_ALLOW_PROXIED_TERMINAL = optIn;
  t.after(() => {
    if (previous === undefined) delete process.env.ETUDE_ALLOW_PROXIED_TERMINAL;
    else process.env.ETUDE_ALLOW_PROXIED_TERMINAL = previous;
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
  });
  const e = await Etude.open(join(home, "test.db"), { home });
  const options = { token, localOnly };
  const app = createApp(e, options);
  const server = new EventEmitter();
  const detach = attachRealtimeWs(server, e, options);
  t.after(async () => {
    const pool = terminals(e);
    const closed = pool.list().map(({ id }) => pool.get(id)!.closed);
    detach();
    e.close();
    await Promise.all(closed);
    rmSync(home, { recursive: true, force: true });
  });

  function http(headers: RequestHeaders, path: string, method = "GET") {
    return app.request(local.origin + "/api/terminal/" + path, {
      method, headers: { ...headers, "content-type": "application/json" },
      body: method === "POST" ? JSON.stringify({ cwd: home }) : undefined,
    });
  }

  function upgrade(headers: RequestHeaders, query: string) {
    let status = 0;
    const socket = new Duplex({
      read() {},
      write(data: Buffer, _, done) {
        if (!status) status = Number(data.toString().split(" ")[1]);
        done();
      },
    });
    server.emit("upgrade", {
      method: "GET", url: "/api/terminal/ws?" + query,
      headers: { ...headers, upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": "AAAAAAAAAAAAAAAAAAAAAA==" },
    }, socket, Buffer.alloc(0));
    socket.destroy();
    return status;
  }

  async function check(headers: RequestHeaders, expected: number, query = "") {
    const message = JSON.stringify(headers);
    assert.equal((await http(headers, "available?" + query)).status, expected, message);
    assert.equal((await http(headers, "sessions/preview?" + query, "POST")).status, expected, message);
    // Only an authorized upgrade reaches session lookup.
    assert.equal(upgrade(headers, "id=missing&" + query), expected === 200 ? 404 : expected, message);
  }
  return { app, e, check, http, upgrade };
}

test("proxy opt-in never enables terminal routes on a nonlocal listener", async (t) => {
  const { check } = await fixture(t, "1", undefined, false);
  await check(proxy, 404);
});

if (defaultDriver() === "wasm") {
  test("proxy opt-in never enables a WASM terminal", async (t) => {
    const { check } = await fixture(t, "1");
    await check(local, 404);
    await check(proxy, 404);
  });
} else {
  test("terminal defaults to direct loopback on HTTP and WebSocket", async (t) => {
    const { check } = await fixture(t);
    for (const name of [host, "localhost", "[::1]:4610"]) await check({ host: name, origin: "http://" + name }, 200);
    await check({ host }, 200);
    await check({ host, origin: "app://etude" }, 403);
    await check({ host: external, origin: "http://" + external }, 403);
    for (const name of ["forwarded", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto"])
      await check({ ...local, [name]: host }, 403);
    await check(proxy, 403);
    await check({ ...local, "sec-fetch-site": "cross-site" }, 403);
  });

  test("desktop origin needs the launch token and direct access by default", async (t) => {
    const { check } = await fixture(t, undefined, "fixture");
    const desktop = { host, origin: "app://etude" };
    await check(desktop, 401);
    await check(desktop, 200, "token=fixture");
    const auth = { ...desktop, authorization: "Bearer fixture" };
    await check(auth, 200);
    await check({ ...auth, "x-forwarded-for": "127.0.0.1" }, 403);
  });

  test("only the exact proxy opt-in enables forwarded terminal requests", async (t) => {
    const { check } = await fixture(t, "true");
    await check(proxy, 403);
  });

  test("proxy opt-in accepts one matching authority for reads, writes and upgrades", async (t) => {
    const { check, http, upgrade } = await fixture(t, "1");
    await check(proxy, 200);
    await check({ ...proxy, origin: "http://" + external, "sec-fetch-site": "none" }, 200);
    await check({ ...proxy, "x-forwarded-host": "demo.tail.ts.net:443", origin: "https://demo.tail.ts.net:443" }, 200);
    await check({ host }, 200);
    await check({ ...proxy, "x-forwarded-proto": "https" }, 200);
    await check({ host: external, "x-forwarded-for": "127.0.0.1", origin: proxy.origin }, 200);
    // Browsers omit Origin on same-origin GETs (like /api/terminal/available) and send Sec-Fetch-Site: same-origin.
    const sameOriginGet = { host, "x-forwarded-host": external, "x-forwarded-for": "127.0.0.1", "x-forwarded-proto": "https", "sec-fetch-site": "same-origin" };
    assert.equal((await http(sameOriginGet, "available")).status, 200);
    assert.equal((await http(sameOriginGet, "sessions", "POST")).status, 403);
    assert.equal(upgrade(sameOriginGet, "id=missing"), 403);
    const response = await http(proxy, "sessions", "POST");
    assert.equal(response.status, 201);
    const { session } = await response.json() as { session: { id: string } };
    assert.equal(upgrade(proxy, "id=" + session.id), 101);
    assert.equal((await http(proxy, "sessions/" + session.id, "DELETE")).status, 200);
  });

  test("proxy opt-in refuses mismatched origins, ambiguous hosts and unsafe fetch metadata", async (t) => {
    const { check } = await fixture(t, "1");
    await check({ host, "x-forwarded-host": external }, 403);
    await check({ host, "x-forwarded-for": "127.0.0.1" }, 403);
    await check({ ...proxy, "x-forwarded-proto": "http" }, 403);
    await check({ ...proxy, "x-forwarded-proto": "https", origin: "http://" + external }, 403);
    await check({ ...proxy, "x-forwarded-host": external + ", localhost" }, 403);
    for (const origin of ["https://evil.example", "https://demo.tail.ts.net:10007", local.origin, "https://demo.tail.ts.net", proxy.origin + "/", "null", "app://etude"])
      await check({ ...proxy, origin }, 403);
    for (const site of ["cross-site", "same-site", "same-origin, none"]) await check({ ...proxy, "sec-fetch-site": site }, 403);
    for (const value of ["", external + ",localhost", "a b", "user@localhost", "localhost/path", "localhost:65536", "bad..name"])
      await check({ ...proxy, "x-forwarded-host": value, origin: "https://" + value }, 403);
    await check({ "x-forwarded-for": "127.0.0.1" }, 403);
  });

  test("proxied HTTP and WS still require the configured token", async (t) => {
    const { check } = await fixture(t, "1", "fixture");
    await check(proxy, 401);
    await check({ ...proxy, authorization: "Bearer wrong" }, 401, "token=wrong");
    await check({ ...proxy, authorization: "Bearer fixture" }, 200);
    await check(proxy, 200, "token=fixture");
    await check({ ...proxy, origin: "app://etude" }, 403);
    await check({ ...proxy, origin: "app://etude" }, 403, "token=fixture");
    await check({ ...proxy, "sec-fetch-site": "cross-site" }, 403, "token=fixture");
  });

  test("the terminal follows the focused Etudex header, beside the bell during a turn", async (t) => {
    // Vite sets NODE_ENV on first build. Keep subsequent React tests in the same process consistent.
    const mode = process.env.NODE_ENV;
    t.after(() => {
      if (mode === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = mode;
    });
    const { build } = await import("vite");
    const { JSDOM } = await import("jsdom");
    const { app, e } = await fixture(t, "1");
    const chat = agentFor(e).createConversation();
    const result = await build({
      configFile: false, logLevel: "error",
      resolve: { alias: { "@": join(import.meta.dirname, "../web/src") } },
      define: { "process.env.NODE_ENV": '"production"' },
      plugins: [{
        name: "terminal-header-test",
        resolveId: (id) => id.endsWith("header-test") ? "\0header-test" : null,
        load: (id) => id === "\0header-test" ? `
          import { createElement as h } from "react";
          import { createRoot } from "react-dom/client";
          import { TooltipProvider } from "@/components/ui/tooltip";
          import { DockHost } from "@/components/agent-panel";
          import { EtudexPage } from "@/pages/etudex";
          import { TerminalHost } from "@/components/terminal-host";
          const root = createRoot(document.querySelector("main"));
          root.render(h(TooltipProvider, {}, h(TerminalHost, { enabled: true, active: true },
            h(EtudexPage), h(DockHost, { onChanged() {} }))));
          window.unmount = () => root.unmount();
        ` : null,
      }],
      build: { write: false, lib: { entry: "header-test", name: "HeaderTest", formats: ["iife"] } },
    });
    const built = Array.isArray(result) ? result[0] : result;
    assert.ok("output" in built);
    const entry = built.output.find((c) => c.type === "chunk");
    assert.ok(entry);
    const { window } = new JSDOM("<!doctype html><main></main>", {
      url: proxy.origin + "/agents", runScripts: "outside-only", pretendToBeVisual: true,
    });
    t.after(() => { window.unmount?.(); window.close(); });
    const observer = class { observe() {} unobserve() {} disconnect() {} };
    Object.assign(window, {
      TextEncoder, TextDecoder, ResizeObserver: observer, IntersectionObserver: observer,
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    });
    Object.assign(window.Range.prototype, { getClientRects: () => [], getBoundingClientRect: () => new window.DOMRect() });
    Object.assign(window.HTMLCanvasElement.prototype, { getContext: () => null });
    window.HTMLElement.prototype.scrollIntoView = () => {};
    window.__etudeTransport = async (path: string, init: RequestInit) => {
      // Hold one restored turn open and keep the panel from starting a real shell.
      if (path.startsWith("/api/agent/turns/")) return new Promise((_, reject) =>
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true }));
      if (path === "/api/terminal/sessions") return Response.json({ sessions: [] });
      const res = await app.request(path, { ...init, signal: undefined, headers: { ...init.headers, ...proxy } });
      if (path.startsWith("/api/agent/readiness")) return Response.json({ ...await res.json(), status: "ready" });
      if (path.startsWith("/api/agent/conversations/" + chat.id)) return Response.json({ ...await res.json(), running: "turn" });
      return res;
    };
    const pane = (id: string) => ({ k: "pane", id, tabs: ["chat:" + id], active: "chat:" + id });
    window.localStorage.setItem("etude.agent.docked", JSON.stringify([{ key: "a", conv: chat.id }, { key: "b", conv: null }]));
    window.localStorage.setItem("etude.etudex.layout", JSON.stringify({ focus: "b", root: { k: "split", dir: "row", r: 0.5, a: pane("a"), b: pane("b") } }));
    window.eval(entry.code);
    const find = (selector: string) => window.document.querySelector<HTMLButtonElement>(selector);
    const button = "[data-etudex-terminal]";
    await t.waitFor(() => assert.ok(find("[data-pane=b] .note-chat-slot > " + button)));
    assert.equal(window.document.querySelectorAll(button).length, 1);
    assert.equal(find(button)!.title, find(button)!.getAttribute("aria-label"));
    assert.equal(find(button)!.getAttribute("aria-pressed"), "false");
    find("[data-pane=a] [data-etudex-new-chat]")!.focus();
    await t.waitFor(() => assert.ok(find("[data-pane=a] .note-chat-slot > " + button + " + [data-notify-on-done]")));
    assert.equal(window.document.querySelectorAll(button).length, 1);
    for (const pressed of ["true", "false"]) {
      find(button)!.click();
      await t.waitFor(() => assert.equal(find(button)?.getAttribute("aria-pressed"), pressed));
    }
  });
}
