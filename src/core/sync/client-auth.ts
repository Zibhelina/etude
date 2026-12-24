// Local Sync secret storage and expired-token cleanup shared with SyncClient.
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Etude } from "../engine.ts";
import { accountFor, type PendingSecondStep } from "../account.ts";
import { randomBytes } from "./crypto.ts";

/** pendingSecond: an email sign-in waiting for its second step (two-step sign-in), kept beside the token, short-lived. */
export type Secrets = { token?: string; vk?: string; pendingSecond?: PendingSecondStep };

const toHex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

function cloneSecrets(s: Secrets): Secrets {
  return s.pendingSecond ? { ...s, pendingSecond: { ...s.pendingSecond, methods: [...s.pendingSecond.methods] } } : { ...s };
}

function writeSecretFileAtomic(path: string, serialized: string) {
  const tmp = `${path}.${toHex(randomBytes(6))}.tmp`;
  try {
    writeFileSync(tmp, serialized, { mode: 0o600 });
    try {
      chmodSync(tmp, 0o600);
    } catch {}
    renameSync(tmp, path);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

export class SyncSecretStore {
  private readonly e: Etude;
  private readonly isInitialized: () => boolean;
  private readonly fileOf: () => string;
  private cache: { path: string; mtimeMs: number; size: number; ino: number; value: Secrets } | null = null;

  constructor(e: Etude, isInitialized: () => boolean, fileOf: () => string) {
    this.e = e;
    this.isInitialized = isInitialized;
    this.fileOf = fileOf;
  }

  read(): Secrets {
    if (!this.isInitialized()) {
      this.cache = null;
      return {};
    }
    const f = this.fileOf();
    let st: { mtimeMs: number; size: number; ino?: number };
    try {
      st = statSync(f);
    } catch {
      this.cache = null;
      return {};
    }
    const ino = st.ino ?? 0;
    if (this.cache && this.cache.path === f && this.cache.mtimeMs === st.mtimeMs && this.cache.size === st.size && this.cache.ino === ino) {
      return cloneSecrets(this.cache.value);
    }
    const value = JSON.parse(readFileSync(f, "utf8")) as Secrets;
    this.cache = { path: f, mtimeMs: st.mtimeMs, size: st.size, ino, value };
    return cloneSecrets(value);
  }

  save(s: Secrets) {
    const f = this.fileOf();
    this.cache = null;
    mkdirSync(dirname(f), { recursive: true, mode: 0o700 });
    const serialized = JSON.stringify(s);
    writeSecretFileAtomic(f, serialized);
    try {
      const st = statSync(f);
      this.cache = { path: f, mtimeMs: st.mtimeMs, size: st.size, ino: st.ino ?? 0, value: JSON.parse(serialized) as Secrets };
    } catch {
      this.cache = null;
    }
  }

  remove() {
    this.cache = null;
    rmSync(this.fileOf(), { force: true });
  }

  /** Strips an expired/revoked token from sync secrets (keeping `vk`) and the shared account store when matching. */
  forgetExpiredToken(server: string, expiredToken: string) {
    if (!expiredToken) return;
    if (this.isInitialized()) {
      const sec = this.read();
      if (sec.token === expiredToken) {
        const { token: _, ...rest } = sec;
        if (Object.keys(rest).length) this.save(rest);
        else this.remove();
      }
    }
    const acct = accountFor(this.e);
    if (acct.tokenFor(server) === expiredToken) {
      const acctFile = join(this.e.home, "account.json");
      try {
        const raw = JSON.parse(readFileSync(acctFile, "utf8")) as Record<string, unknown>;
        if (raw && typeof raw === "object" && raw.token === expiredToken) {
          delete raw.token;
          delete raw.accountId;
          delete raw.deviceId;
          writeSecretFileAtomic(acctFile, JSON.stringify(raw));
        }
      } catch {
        // Account file absent or unreadable; still clear cached view below.
      }
      acct.clearCache();
    }
  }
}
