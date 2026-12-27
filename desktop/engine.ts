// The engine is `etude serve` from this same folder, run by Electron's own Node in a background
// process. The app reuses one that already serves the same collection (a terminal's), and the one it
// starts takes a new password at every launch, so only this window can use it.
import { randomBytes } from "node:crypto";
import { join, resolve } from "node:path";
import type { UtilityProcess } from "electron";
import { choose, collectionPath, freePort, lastError, portUnusable, probe, probeAt, probeLocal, usualPort } from "./find.ts";
import { StartupError } from "./startup-error.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface StartOptions {
  /** The Etude folder: bin/, src/, web/dist/… */
  root: string;
  env: Record<string, string | undefined>;
  log(line: string): void;
  /** What the engine prints. */
  output(chunk: string): void;
  /** Another computer's Etude to open when it answers (its collection, its agents, its chats); else one starts here. */
  remote?: string | null;
}

const PORTS: Record<string, string> = { "http:": "80", "ws:": "80", "https:": "443", "wss:": "443" };

/** This computer under any of its names. URL() has already lowercased the host and written IPv4 out in full. */
function loopback(host: string): boolean {
  const h = host.replace(/\.$/, "");
  return h === "localhost" || h.endsWith(".localhost") || /^127\.\d+\.\d+\.\d+$/.test(h) || h === "0.0.0.0" || h === "[::1]" || h === "[::]" || /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/.test(h);
}

export class Engine {
  /** Called when an engine this app started stops on its own (75: it restarts after an update). */
  onExit: ((code: number) => void) | null = null;
  readonly origin: string;
  readonly token: string | null;
  readonly collection: string;
  version: string;
  private readonly child: UtilityProcess | null;
  private stopping = false;
  private exited = false;

  private constructor(origin: string, token: string | null, collection: string, version: string, child: UtilityProcess | null) {
    this.origin = new URL(origin).origin;
    this.token = token;
    this.collection = collection;
    this.version = version;
    this.child = child;
    child?.once("exit", () => (this.exited = true));
  }

  /** False when the app uses an engine started elsewhere (a terminal, another computer), which it doesn't stop. */
  get owned(): boolean {
    return !!this.child;
  }

  /** True when the engine is another computer's. */
  get remote(): boolean {
    return !/^http:\/\/127\.0\.0\.1(?::|$)/.test(this.origin);
  }

  /** A URL in the engine, carrying the password; the web app keeps it for its API calls. */
  url(path = "/"): string {
    // A saved pathname can start with two slashes. It must never replace the host.
    const u = new URL(this.origin + (path.startsWith("/") ? path : "/" + path));
    if (this.token) u.searchParams.set("token", this.token);
    return u.toString();
  }

  /** True for the engine's own address: the only one whose pages the app trusts. */
  owns(url: string): boolean {
    return url === this.origin || url.startsWith(this.origin + "/");
  }

  /** True when a request to the URL could reach the engine, under any name this computer has. For keeping others out, not for trust. */
  contains(url: string): boolean {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return false;
    }
    if (!(u.protocol in PORTS)) return false;
    const own = new URL(this.origin);
    if ((u.port || PORTS[u.protocol]) !== (own.port || PORTS[own.protocol])) return false;
    return u.hostname.replace(/\.$/, "") === own.hostname.replace(/\.$/, "") || (loopback(own.hostname) && loopback(u.hostname));
  }

  /** Stops the engine this app started. Settles once it has exited, or after `waitMs` if it takes longer. */
  stop(waitMs = 1500): Promise<void> {
    this.stopping = true;
    const child = this.child;
    if (!child || this.exited) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, waitMs);
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
      child.kill();
    });
  }

  static async start(o: StartOptions): Promise<Engine> {
    if (o.remote) {
      const there = await probeAt(o.remote);
      if (there.kind === "etude") return new Engine(o.remote, null, there.db, there.version, null);
      o.log(`${o.remote} doesn't answer (${there.kind}); using this computer's own collection`);
    }
    const collection = collectionPath(o.env);
    const usual = usualPort(o.env);
    let found = await probeLocal(usual, collection);
    // A running engine on the usual port can be momentarily busy under load: retry before giving up, and never
    // spawn a second engine against the same live collection on a timeout.
    for (let attempt = 1; found.kind === "timeout" && attempt <= 3; attempt++) {
      o.log(`port ${usual} timed out; retrying probe (${attempt}/3)`);
      await sleep(1000);
      found = await probeLocal(usual, collection);
    }
    if (found.kind === "timeout") {
      throw new StartupError("engineTimeout", "the engine didn't answer within 30 seconds");
    }
    const plan = choose(found, collection);
    if (plan.reuse) return new Engine(`http://127.0.0.1:${usual}`, null, collection, found.kind === "etude" ? found.version : "", null);
    if (o.env.ETUDE_REUSE_ONLY === "1") {
      throw new StartupError("engineTimeout", "the engine didn't answer within 30 seconds");
    }
    const port = plan.port === "usual" ? usual : await freePort();
    try {
      return await Engine.spawn(o, port, collection);
    } catch (e) {
      // Something took the usual port between the check and the start, or Windows reserves it.
      if (port === usual && portUnusable(String((e as Error).message))) {
        o.log(`port ${port} can't be used (${(e as Error).message}); trying another`);
        return Engine.spawn(o, await freePort(), collection);
      }
      throw e;
    }
  }

  private static async spawn(o: StartOptions, port: number, collection: string): Promise<Engine> {
    const { utilityProcess } = await import("electron");
    const token = randomBytes(24).toString("base64url");
    o.log(`starting the engine on port ${port} for ${collection}`);
    // The utility process changes directory. Keep the paths used for the collection check.
    const env = { ...o.env };
    if (env.ETUDE_HOME !== undefined) env.ETUDE_HOME = resolve(env.ETUDE_HOME);
    if (env.ETUDE_DB !== undefined) env.ETUDE_DB = collection;
    const child = utilityProcess.fork(join(o.root, "bin", "etude.js"), ["serve", "--host", "127.0.0.1", "--port", String(port)], {
      cwd: o.root,
      serviceName: "Etude engine",
      stdio: "pipe",
      // The password goes in the environment, which other accounts can't read (they can read command
      // lines). ETUDE_SUPERVISED: after an update the engine exits with 75 and the app starts it again.
      // ETUDE_APP: this engine is the app's, so it may send the Privacy-toggled error reports and usage counts.
      env: { ...env, ETUDE_TOKEN: token, ETUDE_SUPERVISED: "1", ETUDE_APP: "desktop", NODE_NO_WARNINGS: "1" },
    });
    let tail = "";
    const keep = (d: Buffer) => {
      const s = d.toString();
      o.output(s);
      tail = (tail + s).slice(-4000);
    };
    child.stdout?.on("data", keep);
    child.stderr?.on("data", keep);
    let exited: number | null = null;
    child.once("exit", (code) => (exited = code));

    const engine = new Engine(`http://127.0.0.1:${port}`, token, collection, "", child);
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      if (exited !== null) {
        const detail = lastError(tail);
        if (detail) throw new Error(detail);
        throw new StartupError("engineExited", `the engine stopped (exit code ${exited})`, { code: exited });
      }
      const p = await probe(port, token);
      if (exited !== null) continue;
      if (p.kind === "etude") {
        engine.version = p.version;
        child.on("exit", (code) => {
          if (!engine.stopping) engine.onExit?.(code);
        });
        return engine;
      }
      await sleep(100);
    }
    void engine.stop();
    throw new StartupError("engineTimeout", "the engine didn't answer within 30 seconds");
  }
}
