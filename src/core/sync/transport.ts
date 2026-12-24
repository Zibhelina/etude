import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import type { VaultKeys } from "./crypto.ts";
import { AccountError } from "../account.ts";
import { retryTransient } from "../net-retry.ts";
import { errorCode } from "../../shared/guards.ts";

export type WireEvent = {id:string;ciphertext:string};
const toB64Url=(b:Uint8Array)=>btoa(Array.from(b,x=>String.fromCharCode(x)).join("")).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const fromB64Url=(s:string)=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),(c)=>c.charCodeAt(0));

export interface Transport {
  keys(): Promise<{keys:VaultKeys;etag:string}|null>;
  putKeys(keys:VaultKeys,etag?:string): Promise<void>;
  push(events:WireEvent[]): Promise<void>;
  /** `seen` tells which event ids this device already has, for a transport that can skip them before reading them. */
  pull(cursor:string,seen?:(id:string)=>boolean): Promise<{events:WireEvent[];cursor:string;more:boolean}>;
  /** `signal` stops a transfer that is no longer wanted. */
  putBlob(name:string,bytes:Uint8Array,signal?:AbortSignal): Promise<void>;
  getBlob(name:string,signal?:AbortSignal): Promise<Uint8Array>;
  /** Bytes stored on the server, when it says. */
  usage?(): Promise<number|null>;
  /** The vault's latest snapshot and its ETag, or null when it has none. Only a server keeps snapshots. */
  snapshot?(): Promise<{pointer:SnapshotPointer;etag:string}|null>;
  /** Points the vault at a new snapshot whose parts are uploaded already; `etag` is the one read, none for the first. Returns the new ETag. */
  putSnapshot?(s:{id:string;seq:number;parts:string[]},etag?:string): Promise<string>;
  deleteBlob?(name:string): Promise<void>;
}
/** etude-cloud's pointer to a snapshot: the seq it covers and its parts (blob names), in order. */
export type SnapshotPointer = {v:1;id:string;seq:number;parts:string[];size:number};
const VALID = /^[\w:.-]{1,128}$/;
/** An event's file name: its id with "~" for ":", which Windows doesn't allow in file names. */
const eventFile = (id: string) => id.replaceAll(":", "~") + ".json";
const keyVersion = (body: string) => createHash("sha256").update(body).digest("hex");
/** Strips weak `W/` prefixes and proxy compression suffixes (e.g. Caddy's `-zstd`/`-gzip`/`-br`) from response ETags. */
export const normalizeEtag = (raw: string | null): string =>
  (raw ?? "").trim().replace(/^W\//i, "").replace(/^"([^"]+)-(?:zstd|gzip|br)"$/i, '"$1"');
const RATE_LIMIT_ATTEMPTS = 30;
const SERVER_RETRY_ATTEMPTS = 4;
const EXPIRED_AUTH_CODES = new Set(["unauthorized", "invalid_token", "token_expired", "signed_out"]);
export class FolderTransport implements Transport {
  readonly folder:string;
  readonly device:string;
  constructor(folder:string,device:string) { this.folder=folder;this.device=device;mkdirSync(folder,{recursive:true}); }
  async keys() {
    const file=join(this.folder,"keys.json");
    if (!existsSync(file)) return null;
    const body=readFileSync(file,"utf8");
    return {keys:JSON.parse(body),etag:keyVersion(body)};
  }
  /** A new vault's keys are written once (wx); with the etag from keys(), they replace the old ones in one rename (a new password). */
  async putKeys(keys:VaultKeys,etag?:string) {
    const file=join(this.folder,"keys.json");
    if (!etag) return writeFileSync(file,JSON.stringify(keys),{flag:"wx",mode:0o600});
    const tmp=`${file}.${randomBytes(6).toString("hex")}.tmp`;
    try {
      writeFileSync(tmp,JSON.stringify(keys),{mode:0o600});
      if (!existsSync(file) || keyVersion(readFileSync(file,"utf8"))!==etag) throw new Error("the vault keys changed; try again");
      renameSync(tmp,file);
    } catch(err) {
      rmSync(tmp,{force:true});
      throw err;
    }
  }
  async push(events:WireEvent[]) {
    const dir=join(this.folder,"events",this.device);
    mkdirSync(dir,{recursive:true});
    for (const e of events) {
      if (!VALID.test(e.id)) throw new Error("invalid event id");
      const file=join(dir,eventFile(e.id));
      if (existsSync(file) || (process.platform!=="win32" && existsSync(join(dir,e.id+".json")))) continue;
      const temp=`${file}.${randomBytes(6).toString("hex")}.tmp`;
      try {
        writeFileSync(temp,JSON.stringify(e),{mode:0o600});
        renameSync(temp,file);
      } catch(err) {
        rmSync(temp,{force:true});
        throw err;
      }
    }
  }
  /**
   * Lists every device's event files and reads only those `seen` doesn't know. Files can arrive in any
   * order (a sync program copies them as it likes), so each pull lists all names rather than resuming.
   */
  async pull(_cursor:string,seen:(id:string)=>boolean=()=>false) {
    const events:WireEvent[]=[];
    const root=join(this.folder,"events");
    if (existsSync(root)) for (const dev of readdirSync(root,{withFileTypes:true})) {
      if (!dev.isDirectory() || !VALID.test(dev.name)) continue;
      for (const file of readdirSync(join(root,dev.name),{withFileTypes:true})) {
        if (!file.isFile() || !file.name.endsWith(".json")) continue;
        const id=file.name.slice(0,-5).replaceAll("~",":");
        if (VALID.test(id) && !seen(id)) events.push(JSON.parse(readFileSync(join(root,dev.name,file.name),"utf8")));
      }
    }
    return {events,cursor:"",more:false};
  }
  async putBlob(name:string,bytes:Uint8Array) {
    const file=this.blob(name);
    mkdirSync(dirname(file),{recursive:true});
    if (existsSync(file)) return;
    const temp=`${file}.${randomBytes(6).toString("hex")}.tmp`;
    try {
      writeFileSync(temp,bytes);
      renameSync(temp,file);
    } catch(err) {
      rmSync(temp,{force:true});
      throw err;
    }
  }
  private blob(name:string) { if (!/^[a-f0-9]{64}$/.test(name)) throw new Error("invalid blob name"); return join(this.folder,"blobs",name); }
  async getBlob(name:string) { return new Uint8Array(readFileSync(this.blob(name))); }
  async deleteBlob(name:string) { rmSync(this.blob(name),{force:true}); }
}
function sleep(ms:number,signal?:AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(signal.reason ?? new DOMException("The operation was aborted.","AbortError"));
  return new Promise<void>((resolve,reject)=>{
    const onAbort=()=>{clearTimeout(timer);reject(signal!.reason ?? new DOMException("The operation was aborted.","AbortError"));};
    const timer=setTimeout(()=>{signal?.removeEventListener("abort",onAbort);resolve();},ms);
    signal?.addEventListener("abort",onAbort,{once:true});
  });
}
export class CloudTransport implements Transport {
  readonly server:string;
  readonly token:string;
  /** Called on HTTP 401 with an expired/revoked auth error code so the client can drop the dead token. */
  onUnauthorized?: (token: string, error: AccountError) => void;
  constructor(server:string,token:string) { this.server=server;this.token=token; }
  async request(path:string,opts:RequestInit={}) {
    const headers=new Headers(opts.headers);
    if (this.token) headers.set("Authorization",`Bearer ${this.token}`);
    let res:Response;
    let rateAttempts=0;
    let serverAttempts=0;
    for (;;) {
      opts.signal?.throwIfAborted();
      const timeout=AbortSignal.timeout(60_000);
      // A dropped connection or refused stream gets a few more tries on a fresh one (net-retry.ts); every request here
      // is safe to repeat (events and blobs are keyed by id or hash).
      res=await retryTransient(()=>fetch(this.server+path,{...opts,headers,signal:opts.signal&&AbortSignal.any?AbortSignal.any([opts.signal,timeout]):timeout}),{signal:opts.signal});
      if (res.status===429 && ++rateAttempts<RATE_LIMIT_ATTEMPTS) {
        // The server limits requests per client address; wait as long as it says, with jitter so parallel transfers spread out.
        await res.body?.cancel();
        const wait=Math.min(60,Number(res.headers.get("retry-after"))||1);
        await sleep(wait*1000+Math.random()*1000,opts.signal??undefined);
        continue;
      }
      if ((res.status===502 || res.status===503 || res.status===504) && ++serverAttempts<SERVER_RETRY_ATTEMPTS) {
        if (res.status===503 && (res.headers.get("content-type")??"").includes("application/json")) {
          const peek=await res.clone().json().catch(()=>null) as {error?:{code?:string}}|null;
          if (peek?.error?.code==="server_keys_off") break;
        }
        await res.body?.cancel();
        const retryAfter=Number(res.headers.get("retry-after"));
        const baseMs=Number.isFinite(retryAfter)&&retryAfter>0 ? Math.min(5_000,retryAfter*1000) : Math.min(5_000,200*2**(serverAttempts-1));
        await sleep(baseMs+Math.random()*100,opts.signal??undefined);
        continue;
      }
      break;
    }
    if (!res.ok) {
      const body=await res.json().catch(()=>null) as {error?:{code?:string;message?:string}}|null;
      const code=body?.error?.code??"error";
      const err=new AccountError(body?.error?.message ?? `Sync server returned ${res.status}`,res.status,code,body?.error??{});
      if (res.status===401 && this.token && EXPIRED_AUTH_CODES.has(code)) {
        this.onUnauthorized?.(this.token,err);
      }
      throw err;
    }
    return res;
  }
  async json(path:string,body:unknown) { return (await this.request(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})).json(); }
  async keys() {
    try { const r=await this.request("/v1/vault/keys");return {keys:await r.json() as VaultKeys,etag:normalizeEtag(r.headers.get("etag"))}; }
    catch(e) { if (errorCode(e) === "no_keys") return null;throw e; }
  }
  async putKeys(keys:VaultKeys,etag?:string) { await this.request("/v1/vault/keys",{method:"PUT",headers:{"Content-Type":"application/json",...(etag?{"If-Match":etag}:{})},body:JSON.stringify(keys)}); }
  /** Sync without a password: the server keeps the vault key and hands it to a device that signed in recently. */
  async serverKey() { const r=await (await this.request("/v1/vault/server-key")).json() as {vk:string};return fromB64Url(r.vk); }
  async putServerKey(vk:Uint8Array,etag?:string) { await this.request("/v1/vault/server-key",{method:"PUT",headers:{"Content-Type":"application/json",...(etag?{"If-Match":etag}:{})},body:JSON.stringify({vk:toB64Url(vk)})}); }
  /** Whether this server can keep vault keys (`/v1/server` → sync.withoutPassword). */
  async keepsKeys() { try { const r=await (await fetch(this.server+"/v1/server",{signal:AbortSignal.timeout(15_000)})).json() as {sync?:{withoutPassword?:unknown}}|null;return !!r?.sync?.withoutPassword; } catch { return false; } }
  async push(events:WireEvent[]) { if (events.length) await this.json("/v1/sync/events",{events}); }
  /** The server's largest page; it also stops a page at 8 MiB of ciphertext. */
  async pull(cursor:string) { const r=await (await this.request(`/v1/sync/events?after=${Number(cursor)||0}&limit=1000`)).json() as Omit<Awaited<ReturnType<Transport["pull"]>>,"cursor">&{cursor:number|string};return {...r,cursor:String(r.cursor)}; }
  async putBlob(name:string,bytes:Uint8Array,signal?:AbortSignal) { await this.request("/v1/blobs/"+name,{method:"PUT",body:new Uint8Array(bytes),signal}); }
  async getBlob(name:string,signal?:AbortSignal) { return new Uint8Array(await (await this.request("/v1/blobs/"+name,{signal})).arrayBuffer()); }
  async usage() { try { const r=await (await this.request("/v1/vault")).json() as {usedBytes?:number};return r.usedBytes||null; } catch { return null; } }
  async snapshot() {
    try { const r=await this.request("/v1/vault/snapshot");return {pointer:await r.json() as SnapshotPointer,etag:normalizeEtag(r.headers.get("etag"))}; }
    catch(e) { if (errorCode(e) === "no_snapshot") return null;throw e; }
  }
  async putSnapshot(s:{id:string;seq:number;parts:string[]},etag?:string) { const r=await this.request("/v1/vault/snapshot",{method:"PUT",headers:{"Content-Type":"application/json",...(etag?{"If-Match":etag}:{})},body:JSON.stringify(s)});return normalizeEtag(r.headers.get("etag")); }
  async deleteBlob(name:string) { await this.request("/v1/blobs/"+name,{method:"DELETE"}); }
}
