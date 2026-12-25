// Where the app's own requests (/api, /frame) go. Normally the Etude server; in the serverless
// build (src/browser) the core runs in a worker in this tab and answers them instead.
// When a remote agent host is configured in serverless mode, /api/agent/* routes there while
// decks, study, notes, media and Sync stay 100% local in the worker.
import {
  isRemoteAgentCooldownActive,
  isRemoteHostBackgrounded,
  markRemoteAgentConnected,
  markRemoteAgentOffline,
  remoteAgentNow,
  remoteHostBackgroundSeq,
} from "./remote-agent.ts";

type Transport = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const local = (): Transport | undefined => (globalThis as { __etudeTransport?: Transport }).__etudeTransport;

// A server started with --token (the desktop app's engine, or one reached from a phone) needs it on
// every API call. Opening the app once with ?token=… stores it for this browser, and the address loses
// it, so it doesn't stay in history or reach anything the page loads.
const TOKEN = (() => {
  let fromUrl: string | null = null;
  try {
    const params = new URLSearchParams(location.search);
    fromUrl = params.get("token");
    if (!fromUrl) return localStorage.getItem("etude.token");
    localStorage.setItem("etude.token", fromUrl);
    params.delete("token");
    const q = params.toString();
    history.replaceState(history.state, "", location.pathname + (q ? `?${q}` : "") + location.hash);
  } catch {}
  return fromUrl;
})();

export const apiToken = () => TOKEN;

const METADATA_GET_PATHS = new Set([
  "/api/agent/profiles",
  "/api/agent/readiness",
  "/api/agent/conversations",
  "/api/agent/conversations/search",
  "/api/agent/models",
  "/api/agent/permission",
  "/api/agent/hermes",
  "/api/agent/stt/models",
  "/api/agent/tts/models",
]);

const METADATA_TIMEOUT_MS = 8000;
const TRANSIENT_RETRY_DELAY_MS = 150;

function wasInterruptedByBackground(bgSeq: number): boolean {
  return isRemoteHostBackgrounded() || bgSeq !== remoteHostBackgroundSeq();
}

function waitDelay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason instanceof Error ? signal.reason : new DOMException("The operation was aborted.", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason instanceof Error ? signal.reason : new DOMException("The operation was aborted.", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function parseOwnUrl(input: RequestInfo | URL): URL | null {
  try {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    // Root-relative paths ("/api/agent/...") always belong to this app, independent of custom-scheme
    // URL.origin quirks in iOS WKWebView (capacitor://localhost vs opaque "null" origin).
    if (raw.startsWith("/") && !raw.startsWith("//")) {
      return new URL(raw, "http://etude.local");
    }
    const base = typeof location !== "undefined" ? location.href : "http://localhost/";
    const u = new URL(raw, base);
    if (typeof location !== "undefined") {
      const customScheme = u.protocol === "capacitor:" || u.protocol === "ionic:" || u.origin === "null" || location.origin === "null";
      const sameOrigin = customScheme
        ? (location.origin !== "null" && `${u.protocol}//${u.host}` === location.origin) ||
          (u.protocol === location.protocol && u.host === location.host)
        : u.origin === location.origin;
      if (!sameOrigin) return null;
    }
    return u;
  } catch {
    return null;
  }
}

const isApi = (input: RequestInfo | URL) => {
  const u = parseOwnUrl(input);
  return !!u && u.pathname.startsWith("/api/");
};

export function isAgentMetadataGet(method: string, pathname: string): boolean {
  if (method !== "GET") return false;
  if (METADATA_GET_PATHS.has(pathname)) return true;
  return /^\/api\/agent\/conversations\/[^/]+$/.test(pathname);
}

const REMOTE_FOLDER_FALLBACK_PATHS = new Set([
  "/api/folders",
  "/api/folders/entries",
  "/api/folders/stamps",
  "/api/folders/sync",
  "/api/folders/resolve",
]);

function isRemoteFolderPath(pathname: string): boolean {
  return pathname === "/api/folders" || pathname.startsWith("/api/folders/");
}

function isRemoteFsNotePath(pathname: string): boolean {
  const m = /^\/api\/notes\/([^/]+)(?:\/|$)/.exec(pathname);
  if (!m) return false;
  try {
    return decodeURIComponent(m[1]).startsWith("fs:");
  } catch {
    return m[1].startsWith("fs:") || m[1].startsWith("fs%3A") || m[1].startsWith("fs%3a");
  }
}

function isRemoteCreateInFsFolder(method: string, pathname: string, init?: RequestInit): boolean {
  if (method !== "POST" || pathname !== "/api/notes" || typeof init?.body !== "string") return false;
  if (!init.body.includes("fs:")) return false;
  try {
    const parsed = JSON.parse(init.body) as { parentId?: unknown };
    return typeof parsed?.parentId === "string" && parsed.parentId.startsWith("fs:");
  } catch {
    return false;
  }
}

function buildRemoteRequestInit(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  token: string,
  signal?: AbortSignal,
): { method: string; req: RequestInit } {
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const req: RequestInit = { method, credentials: "omit" };
  if ([...headers.keys()].length > 0) req.headers = headers;
  if (signal) req.signal = signal;
  if (method !== "GET" && method !== "HEAD" && init?.body !== undefined) req.body = init.body;
  if (init?.keepalive !== undefined) req.keepalive = init.keepalive;
  return { method, req };
}

async function fetchRemoteWithTimeout(
  url: string,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  token: string,
  timeoutMs: number,
  opts: { markOfflineOnNetworkError?: boolean } = {},
): Promise<Response> {
  const callerSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
  if (callerSignal?.aborted) {
    throw callerSignal.reason instanceof Error
      ? callerSignal.reason
      : new DOMException("The operation was aborted.", "AbortError");
  }
  const bgSeq = remoteHostBackgroundSeq();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  const onAbort = () => ctl.abort(callerSignal?.reason);
  callerSignal?.addEventListener("abort", onAbort, { once: true });
  try {
    const { req } = buildRemoteRequestInit(input, init, token, ctl.signal);
    const res = await fetch(url, req);
    if (res.status === 401) {
      markRemoteAgentOffline(authErrorMessage(!!token), { unauthorized: true });
    } else {
      markRemoteAgentConnected();
    }
    return res;
  } catch (err) {
    if (callerSignal?.aborted) throw err;
    if (opts.markOfflineOnNetworkError && !wasInterruptedByBackground(bgSeq)) {
      markRemoteAgentOffline("Couldn't reach the remote host.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", onAbort);
  }
}

async function fetchViaRemoteFolder(
  localTransport: Transport,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  parsed: URL,
): Promise<Response> {
  const remote = remoteAgentNow();
  if (!remote.url) return localTransport(input, init);
  const fallback = REMOTE_FOLDER_FALLBACK_PATHS.has(parsed.pathname);
  if (fallback && isRemoteAgentCooldownActive()) return localTransport(input, init);
  const targetUrl = `${remote.url}${parsed.pathname}${parsed.search}`;
  try {
    const res = fallback
      ? await fetchRemoteWithTimeout(targetUrl, input, init, remote.token, METADATA_TIMEOUT_MS)
      : await (async () => {
          const callerSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
          const { req } = buildRemoteRequestInit(input, init, remote.token, callerSignal);
          const r = await fetch(targetUrl, req);
          if (r.status === 401) markRemoteAgentOffline(authErrorMessage(!!remote.token), { unauthorized: true });
          else markRemoteAgentConnected();
          return r;
        })();
    if (fallback && res.status === 401) return localTransport(input, init);
    return res;
  } catch (err) {
    if (fallback) return localTransport(input, init);
    throw err;
  }
}

async function fetchMergedPreviews(
  localTransport: Transport,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  parsed: URL,
): Promise<Response> {
  const remote = remoteAgentNow();
  const ids = parsed.searchParams.getAll("id");
  const fsIds = ids.filter((id) => id.startsWith("fs:"));
  if (!remote.url || !fsIds.length) return localTransport(input, init);
  const localIds = ids.filter((id) => !id.startsWith("fs:"));
  if (!localIds.length) {
    if (isRemoteAgentCooldownActive()) return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
    try {
      const res = await fetchRemoteWithTimeout(`${remote.url}${parsed.pathname}${parsed.search}`, input, init, remote.token, METADATA_TIMEOUT_MS);
      return res.ok ? res : new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
    } catch {
      return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
    }
  }
  const localQs = new URLSearchParams(localIds.map((id) => ["id", id])).toString();
  const remoteQs = new URLSearchParams(fsIds.map((id) => ["id", id])).toString();
  const [localRes, remoteRes] = await Promise.all([
    localTransport(`${parsed.pathname}?${localQs}`, init),
    isRemoteAgentCooldownActive()
      ? Promise.resolve(null)
      : fetchRemoteWithTimeout(`${remote.url}${parsed.pathname}?${remoteQs}`, input, init, remote.token, METADATA_TIMEOUT_MS).catch(() => null),
  ]);
  const localData = localRes.ok ? ((await localRes.json()) as unknown[]) : [];
  const remoteData = remoteRes?.ok ? ((await remoteRes.json()) as unknown[]) : [];
  return new Response(JSON.stringify([...localData, ...remoteData]), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

async function fetchMergedFsNoteList(
  localTransport: Transport,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  parsed: URL,
): Promise<Response> {
  const remote = remoteAgentNow();
  if (!remote.url || isRemoteAgentCooldownActive()) return localTransport(input, init);
  const [localRes, remoteRes] = await Promise.all([
    localTransport(input, init),
    fetchRemoteWithTimeout(`${remote.url}${parsed.pathname}${parsed.search}`, input, init, remote.token, METADATA_TIMEOUT_MS).catch(() => null),
  ]);
  if (!localRes.ok) return localRes;
  if (!remoteRes?.ok) return localRes;
  const localRows = (await localRes.json()) as { id?: string }[];
  const remoteRows = (await remoteRes.json()) as { id?: string }[];
  const seen = new Set(localRows.map((r) => r.id).filter(Boolean));
  const merged = [...localRows];
  for (const row of remoteRows) {
    if (typeof row?.id === "string" && row.id.startsWith("fs:") && !seen.has(row.id)) {
      seen.add(row.id);
      merged.push(row);
    }
  }
  return new Response(JSON.stringify(merged), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function authErrorMessage(hasToken: boolean): string {
  return hasToken
    ? "Unauthorized — check your access token."
    : "This server requires an access token.";
}

async function fetchViaRemoteAgent(
  localTransport: Transport,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  parsed: URL,
): Promise<Response> {
  const remote = remoteAgentNow();
  if (!remote.url) return localTransport(input, init);

  // While the remote host is in offline cooldown, fall back to the local worker immediately so
  // offline chats with built-in cloud models (and UI loads) never hang.
  if (isRemoteAgentCooldownActive()) return localTransport(input, init);

  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const metadataGet = isAgentMetadataGet(method, parsed.pathname);
  const targetUrl = `${remote.url}${parsed.pathname}${parsed.search}`;

  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  if (remote.token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${remote.token}`);
  }
  const hasHeaders = [...headers.keys()].length > 0;

  const callerSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);

  const buildInit = (signal?: AbortSignal): RequestInit => {
    const req: RequestInit = { method, credentials: "omit" };
    if (hasHeaders) req.headers = headers;
    if (signal) req.signal = signal;
    if (method !== "GET" && method !== "HEAD" && init?.body !== undefined) req.body = init.body;
    if (init?.keepalive !== undefined) req.keepalive = init.keepalive;
    return req;
  };

  if (metadataGet) {
    if (callerSignal?.aborted) {
      throw callerSignal.reason instanceof Error
        ? callerSignal.reason
        : new DOMException("The operation was aborted.", "AbortError");
    }
    const attemptFetch = async (): Promise<{ res: Response } | { timedOut: boolean; err: unknown; bgSeq: number }> => {
      const bgSeq = remoteHostBackgroundSeq();
      const ctl = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        ctl.abort();
      }, METADATA_TIMEOUT_MS);
      const onCallerAbort = () => ctl.abort(callerSignal?.reason);
      callerSignal?.addEventListener("abort", onCallerAbort, { once: true });
      try {
        const res = await fetch(targetUrl, buildInit(ctl.signal));
        return { res };
      } catch (err) {
        if (callerSignal?.aborted) throw err;
        return { timedOut, err, bgSeq };
      } finally {
        clearTimeout(timer);
        callerSignal?.removeEventListener("abort", onCallerAbort);
      }
    };

    let attempt = await attemptFetch();
    // Retry once on transient network/socket errors (e.g. stale iOS WKWebView HTTP/2 connection after backgrounding).
    if (!("res" in attempt) && !attempt.timedOut && !isRemoteHostBackgrounded()) {
      await waitDelay(TRANSIENT_RETRY_DELAY_MS, callerSignal);
      attempt = await attemptFetch();
    }

    if ("res" in attempt) {
      if (attempt.res.status === 401) {
        markRemoteAgentOffline(authErrorMessage(!!remote.token), { unauthorized: true });
        return localTransport(input, init);
      }
      markRemoteAgentConnected();
      return attempt.res;
    }

    if (wasInterruptedByBackground(attempt.bgSeq)) {
      throw attempt.err;
    }
    markRemoteAgentOffline(attempt.timedOut ? "Timed out reaching the remote host." : "Couldn't reach the remote host.");
    return localTransport(input, init);
  }

  let attemptBgSeq = remoteHostBackgroundSeq();
  const retryableGet =
    method === "GET" &&
    (parsed.pathname === "/api/agent/controls" ||
      /^\/api\/agent\/conversations\/[^/]+\/attachments\/[^/]+$/.test(parsed.pathname));
  try {
    let res: Response;
    try {
      res = await fetch(targetUrl, buildInit(callerSignal));
    } catch (firstErr) {
      if (callerSignal?.aborted || !retryableGet || isRemoteHostBackgrounded()) throw firstErr;
      await waitDelay(TRANSIENT_RETRY_DELAY_MS, callerSignal);
      attemptBgSeq = remoteHostBackgroundSeq();
      res = await fetch(targetUrl, buildInit(callerSignal));
    }
    if (res.status === 401) {
      markRemoteAgentOffline(authErrorMessage(!!remote.token), { unauthorized: true });
    } else {
      markRemoteAgentConnected();
    }
    return res;
  } catch (err) {
    if (callerSignal?.aborted) throw err;
    if (wasInterruptedByBackground(attemptBgSeq)) throw err;
    markRemoteAgentOffline("Couldn't reach the remote host.");
    if (retryableGet) {
      return localTransport(input, init);
    }
    throw new Error("Couldn't reach the remote agent host. Check your connection or retry in Settings.");
  }
}

/** Appends `?token=…` to a same-origin `/api/…` URL when the server needs one (for `<img>`, `<video>`, `<a>`, pdf.js). */
export function withApiToken(url: string): string {
  if (!TOKEN || !isApi(url)) return url;
  const u = new URL(url, location.href);
  if (u.searchParams.has("token")) return url;
  const [head, hash = ""] = url.split("#", 2);
  return `${head}${head.includes("?") ? "&" : "?"}token=${encodeURIComponent(TOKEN)}${hash ? `#${hash}` : ""}`;
}

/** `fetch` for Etude's own URLs, with the server's token on API calls. */
export const etudeFetch: Transport = (input, init) => {
  const l = local();
  if (l) {
    const parsed = parseOwnUrl(input);
    if (parsed && remoteAgentNow().url) {
      const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
      if (parsed.pathname.startsWith("/api/agent/")) {
        return fetchViaRemoteAgent(l, input, init, parsed);
      }
      if (isRemoteFolderPath(parsed.pathname) || isRemoteFsNotePath(parsed.pathname) || isRemoteCreateInFsFolder(method, parsed.pathname, init)) {
        return fetchViaRemoteFolder(l, input, init, parsed);
      }
      if (method === "GET" && parsed.pathname === "/api/notes/previews") {
        return fetchMergedPreviews(l, input, init, parsed);
      }
      if (
        method === "GET" &&
        (parsed.pathname === "/api/notes/search" || parsed.pathname === "/api/notes/pinned" || parsed.pathname === "/api/notes/recent")
      ) {
        return fetchMergedFsNoteList(l, input, init, parsed);
      }
    }
    return l(input, init);
  }
  if (!TOKEN || !isApi(input)) return fetch(input, init);
  const headers = new Headers(init?.headers);
  if (!headers.has("Authorization")) headers.set("Authorization", `Bearer ${TOKEN}`);
  return fetch(input, { ...init, headers });
};

/** True when there is no server: the core runs in this tab. */
export const isLocal = () => !!local();
