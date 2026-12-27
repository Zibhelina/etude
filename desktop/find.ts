// Finding the engine: which collection, which port, and whether the engine already running there can
// be reused. No Electron here, so the tests and the repo's type check run without it installed.
import { randomBytes } from "node:crypto";
import { createServer, type AddressInfo } from "node:net";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { readServeHandshake, verifyHandshakeProof } from "../src/server/handshake.ts";

/** Where `etude serve` listens unless told otherwise: $ETUDE_PORT, else 4610. */
export const usualPort = (env: Record<string, string | undefined>) => Number(env.ETUDE_PORT) || 4610;

/** The collection the CLI opens: $ETUDE_DB, else $ETUDE_HOME/etude.db, else ~/.etude/etude.db. */
export function collectionPath(env: Record<string, string | undefined>): string {
  const home = resolve(env.ETUDE_HOME ?? join(homedir(), ".etude"));
  return resolve(env.ETUDE_DB ?? join(home, "etude.db"));
}

/** Mac and Windows file names ignore case. */
export function samePath(a: string, b: string, platform: string = process.platform): boolean {
  const norm = (p: string) => (platform === "darwin" || platform === "win32" ? resolve(p).toLowerCase() : resolve(p));
  return norm(a) === norm(b);
}

export type Probe =
  | { kind: "free" }
  | { kind: "etude"; db: string; version: string; verified?: boolean }
  | { kind: "timeout" }
  | { kind: "other" };

/** What answers on this port: nothing, an Etude engine (and which collection it has open), a timed-out server, or anything else. */
export const probe = (port: number, token?: string): Promise<Probe> => probeAt(`http://127.0.0.1:${port}`, token);

/**
 * Probes a local unauthenticated engine on `port` and cryptographically verifies it against the
 * collection's mode-0600 handshake file so a rogue localhost process cannot spoof engine reuse.
 */
export async function probeLocal(port: number, collection: string, timeoutMs = 5000): Promise<Probe> {
  const hs = readServeHandshake(collection);
  const canVerify = !!hs && hs.port === port && samePath(hs.dbPath, collection);
  const nonce = canVerify ? randomBytes(16).toString("hex") : null;
  const query = nonce ? `?handshake=${nonce}` : "";
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/settings${query}`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { kind: "other" };
    const body = (await res.json().catch(() => null)) as { dbPath?: unknown; version?: unknown; engineProof?: unknown } | null;
    if (typeof body?.dbPath !== "string") return { kind: "other" };
    const verified =
      canVerify &&
      !!nonce &&
      samePath(body.dbPath, collection) &&
      typeof body.engineProof === "string" &&
      verifyHandshakeProof(hs.secret, nonce, body.engineProof);
    return { kind: "etude", db: body.dbPath, version: String(body.version ?? ""), verified };
  } catch (e) {
    const err = e as { name?: string; cause?: { code?: string } };
    if (err.cause?.code === "ECONNREFUSED") return { kind: "free" };
    if (err.name === "TimeoutError" || err.name === "AbortError") return { kind: "timeout" };
    return { kind: "other" };
  }
}

/** The same at any address: another computer's Etude too (`remote` in desktop.json, or $ETUDE_REMOTE). */
export async function probeAt(origin: string, token?: string, timeoutMs?: number): Promise<Probe> {
  try {
    const res = await fetch(`${origin}/api/settings`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
      signal: AbortSignal.timeout(timeoutMs ?? (origin.startsWith("http://127.0.0.1:") ? 5000 : 8000)),
    });
    if (!res.ok) return { kind: "other" };
    const body = (await res.json().catch(() => null)) as { dbPath?: unknown; version?: unknown } | null;
    return typeof body?.dbPath === "string" ? { kind: "etude", db: body.dbPath, version: String(body.version ?? "") } : { kind: "other" };
  } catch (e) {
    const err = e as { name?: string; cause?: { code?: string } };
    if (err.cause?.code === "ECONNREFUSED") return { kind: "free" };
    if (err.name === "TimeoutError" || err.name === "AbortError") return { kind: "timeout" };
    return { kind: "other" };
  }
}

/** An Etude on another computer to open instead of starting one here: an http(s) origin, or null. */
export function remoteOrigin(v: unknown): string | null {
  if (typeof v !== "string" || !v.trim()) return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

/**
 * Reuse the engine on the usual port only if it opens this same collection AND passed the
 * per-collection handshake proof: another account's engine, a spoofed localhost listener, or one
 * with a password is not reused. Otherwise start one, on the usual port if free.
 */
export function choose(found: Probe, collection: string): { reuse: true } | { reuse: false; port: "usual" | "any" } {
  if (found.kind === "etude" && found.verified === true && samePath(found.db, collection)) return { reuse: true };
  return { reuse: false, port: found.kind === "free" ? "usual" : "any" };
}

export function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const s = createServer();
    s.once("error", fail);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => done(port));
    });
  });
}

/** Whether the engine couldn't listen on a port and another one may work: taken (EADDRINUSE), or reserved by Windows (EACCES, e.g. by Hyper-V or WSL). */
export function portUnusable(message: string): boolean {
  return /\b(EADDRINUSE|EACCES)\b/.test(message);
}

/** The line of the engine's output that says what went wrong, for the error page. */
export function lastError(output: string): string | null {
  const lines = output.split("\n").map((l) => l.trim()).filter(Boolean);
  const back = [...lines].reverse();
  // A thrown error's own line ("Error: ...", "TypeError [CODE]: ..."), before stack frames like "at emitErrorNT (...)".
  const line = back.find((l) => /^\w*Error\b/.test(l)) ?? back.find((l) => /error/i.test(l) && !l.startsWith("at ")) ?? lines.at(-1);
  return line ? line.slice(0, 300) : null;
}
