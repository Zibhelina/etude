// Per-collection local handshake proof so the desktop app only reuses a genuine `etude serve`
// started by this user for the same collection, preventing localhost port-reuse spoofing.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export const HANDSHAKE_NONCE_RE = /^[0-9a-f]{16,64}$/i;
const HANDSHAKE_HEX_64_RE = /^[0-9a-f]{64}$/i;

export interface ServeHandshake {
  pid: number;
  port: number;
  dbPath: string;
  secret: string;
}

/** Deterministic handshake metadata path inside the collection's directory, keyed by resolved dbPath. */
export function handshakePath(dbPath: string, platform: string = process.platform): string {
  const resolved = resolve(dbPath);
  const key = platform === "darwin" || platform === "win32" ? resolved.toLowerCase() : resolved;
  const hash = createHash("sha256").update(key).digest("hex").slice(0, 16);
  return join(dirname(resolved), `.etude-serve-handshake-${hash}.json`);
}

export function computeHandshakeProof(secret: string, nonce: string): string {
  return createHmac("sha256", secret).update(nonce).digest("hex");
}

export function verifyHandshakeProof(secret: string, nonce: string, proof: string): boolean {
  if (!HANDSHAKE_NONCE_RE.test(nonce) || !HANDSHAKE_HEX_64_RE.test(proof)) return false;
  const expected = Buffer.from(computeHandshakeProof(secret, nonce), "hex");
  const actual = Buffer.from(proof, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Atomically writes the per-launch handshake record with mode 0600 on POSIX systems. */
export function writeServeHandshake(dbPath: string, entry: ServeHandshake): string {
  const file = handshakePath(dbPath);
  const dir = dirname(file);
  mkdirSync(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(entry) + "\n", { mode: 0o600, flag: "wx" });
    try {
      chmodSync(tmp, 0o600);
    } catch {
      // Non-POSIX platforms (Windows) ignore chmod semantics; file ACLs govern user access.
    }
    renameSync(tmp, file);
  } catch (err) {
    try {
      unlinkSync(tmp);
    } catch {
      // Temp file may not exist if creation itself failed.
    }
    throw err;
  }
  return file;
}

function parseHandshake(raw: string): ServeHandshake | null {
  try {
    const parsed = JSON.parse(raw) as Partial<ServeHandshake> | null;
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.pid !== "number" || !Number.isInteger(parsed.pid) || parsed.pid <= 0) return null;
    if (typeof parsed.port !== "number" || !Number.isInteger(parsed.port) || parsed.port < 1 || parsed.port > 65535) return null;
    if (typeof parsed.dbPath !== "string" || !parsed.dbPath) return null;
    if (typeof parsed.secret !== "string" || !HANDSHAKE_HEX_64_RE.test(parsed.secret)) return null;
    return { pid: parsed.pid, port: parsed.port, dbPath: parsed.dbPath, secret: parsed.secret };
  } catch {
    return null;
  }
}

/** Reads and validates the local handshake file, refusing symlinks and overly permissive POSIX modes. */
export function readServeHandshake(dbPath: string): ServeHandshake | null {
  const file = handshakePath(dbPath);
  try {
    if (process.platform === "win32") {
      const st = lstatSync(file);
      if (!st.isFile()) return null;
      return parseHandshake(readFileSync(file, "utf8"));
    }
    const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const st = fstatSync(fd);
      if (!st.isFile()) return null;
      if ((st.mode & 0o077) !== 0) return null;
      if (typeof process.getuid === "function" && st.uid !== process.getuid()) return null;
      return parseHandshake(readFileSync(fd, "utf8"));
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

/** Removes the handshake file on shutdown only if it still belongs to this server's secret. */
export function removeServeHandshake(dbPath: string, secret: string): void {
  const file = handshakePath(dbPath);
  try {
    const current = parseHandshake(readFileSync(file, "utf8"));
    if (current?.secret === secret) unlinkSync(file);
  } catch {
    // Already removed or unreadable during shutdown.
  }
}
