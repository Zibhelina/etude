import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createHash, createSign, generateKeyPairSync } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  beginChatGptLogin,
  buildAuthorizeUrl,
  chatGptEndpoints,
  chatGptLogout,
  chatGptPaths,
  chatGptResponses,
  chatGptStatus,
  clearChatGptCaches,
  failureMessage,
  getChatGptCredentials,
  importChatGptCredentials,
  listChatGptModels,
  readChatGptCredentials,
  saveChatGptCredentials,
  verifyIdToken,
  ChatGptError,
  CHATGPT_PLAN_SCOPE,
  CHATGPT_SCOPES,
  setChatGptNativeHost,
  refreshChatGpt,
  type ChatGptEndpoints,
  type ChatGptLoginSession,
  type ChatGptNativeHost,
} from "../src/core/chatgpt.ts";
import { aiVerdict } from "../src/core/ai.ts";
import { llmTurn } from "../src/core/agent-llm.ts";
import { Etude } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";
import { run } from "../src/cli/run.ts";

// ---------------------------------------------------------------- fake OpenAI

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const sha256 = (s: string) => b64url(createHash("sha256").update(s).digest());

interface Fake {
  base: string;
  endpoints: ChatGptEndpoints;
  mode: "text" | "json" | "usage-limit" | "not-eligible" | "no-completed";
  bodies: any[];
  tokens: { grant: string; refresh?: string }[];
  /** Everything the browser would have sent back from /authorize. */
  pending: { challenge: string; nonce: string; state: string; redirectUri: string } | null;
  registerAuthorize(url: string): void;
  approve(clientId: string): { code: string; state: string };
  mint(claims: Record<string, unknown>): string;
  usedRefreshTokens: Set<string>;
  revoked: Set<string>;
  close(): Promise<void>;
}

async function fakeOpenAi(): Promise<Fake> {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const kid = "test-key-1";
  const jwk = publicKey.export({ format: "jwk" }) as Record<string, string>;
  const codes = new Map<string, { challenge: string; nonce: string; redirectUri: string; clientId: string }>();
  const refreshTokens = new Set<string>();
  const usedRefreshTokens = new Set<string>();
  const revoked = new Set<string>();
  let serial = 0;

  const fake = {
    base: "",
    mode: "text" as Fake["mode"],
    bodies: [] as any[],
    tokens: [] as { grant: string; refresh?: string }[],
    pending: null as Fake["pending"],
    usedRefreshTokens,
    revoked,
  } as unknown as Fake;

  const mint = (claims: Record<string, unknown>) => {
    const header = b64url(JSON.stringify({ alg: "RS256", kid, typ: "JWT" }));
    const payload = b64url(JSON.stringify(claims));
    const sig = createSign("RSA-SHA256").update(`${header}.${payload}`).sign(privateKey);
    return `${header}.${payload}.${sig.toString("base64url")}`;
  };
  fake.mint = mint;

  const issueTokens = (clientId: string, nonce: string) => {
    serial += 1;
    const n = serial;
    const access = `access-${n}`;
    const refresh = `refresh-${n}`;
    refreshTokens.add(refresh);
    return {
      access_token: access,
      refresh_token: refresh,
      id_token: mint({
        iss: "https://auth.openai.com",
        sub: "user-abc",
        aud: clientId,
        exp: Math.floor(Date.now() / 1000) + 3600,
        iat: Math.floor(Date.now() / 1000),
        nonce,
        email: "user@example.com",
        "https://api.openai.com/auth": { chatgpt_plan_type: "plus" },
      }),
      token_type: "Bearer",
      expires_in: 3600,
      scope: CHATGPT_SCOPES.join(" "),
      earliest_refresh_at: new Date(Date.now() + 500).toISOString(),
    };
  };

  const readBody = async (req: any) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    return Buffer.concat(chunks).toString();
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === "/jwks") return json(200, { keys: [{ ...jwk, kid, alg: "RS256", use: "sig" }] });
    if (url.pathname === "/.well-known/openid-configuration")
      return json(200, { issuer: "https://auth.openai.com", jwks_uri: `${fake.base}/jwks`, revocation_endpoint: `${fake.base}/revoke` });
    if (url.pathname === "/revoke") {
      const form = new URLSearchParams(await readBody(req));
      if (form.get("token")) revoked.add(form.get("token")!);
      res.writeHead(200);
      return res.end();
    }
    if (url.pathname === "/v1/models") {
      return json(200, {
        models: [
          { slug: "gpt-6.1-sol", display_name: "GPT-6.1 Sol", visibility: "list" },
          { slug: "gpt-hidden", display_name: "Hidden", visibility: "hidden" },
        ],
      });
    }
    if (url.pathname === "/token") {
      const form = new URLSearchParams(await readBody(req));
      const grant = form.get("grant_type") ?? "";
      fake.tokens.push({ grant, refresh: form.get("refresh_token") ?? undefined });
      if (grant === "authorization_code") {
        const rec = codes.get(form.get("code") ?? "");
        if (!rec) return json(400, { error: "invalid_grant", error_description: "unknown code" });
        if (form.get("client_id") !== rec.clientId) return json(400, { error: "invalid_client" });
        if (form.get("redirect_uri") !== rec.redirectUri) return json(400, { error: "invalid_grant", error_description: "redirect_uri mismatch" });
        if (sha256(form.get("code_verifier") ?? "") !== rec.challenge) return json(400, { error: "invalid_grant", error_description: "PKCE mismatch" });
        codes.delete(form.get("code")!);
        return json(200, issueTokens(rec.clientId, rec.nonce));
      }
      if (grant === "refresh_token") {
        const rt = form.get("refresh_token") ?? "";
        if (revoked.has(rt) || usedRefreshTokens.has(rt) || !refreshTokens.has(rt))
          return json(400, { error: "invalid_grant", error_description: "refresh token is not usable" });
        usedRefreshTokens.add(rt);
        refreshTokens.delete(rt);
        return json(200, issueTokens(form.get("client_id") ?? "", fake.pending?.nonce ?? ""));
      }
      return json(400, { error: "unsupported_grant_type" });
    }
    if (url.pathname === "/v1/responses" && req.method === "POST") {
      const body = JSON.parse(await readBody(req));
      fake.bodies.push(body);
      if (fake.mode === "not-eligible")
        return json(403, { error: { code: "subscription_sharing_user_not_eligible", message: "not eligible" } });
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
      const send = (event: unknown) => res.write(`data: ${JSON.stringify(event)}\n\n`);
      send({ type: "response.created", response: { model: body.model } });
      if (fake.mode === "usage-limit") {
        send({ type: "response.failed", response: { error: { code: "subscription_sharing_usage_limit_exceeded", message: "limit reached" } } });
        return res.end();
      }
      if (fake.mode === "no-completed") {
        send({ type: "response.output_text.delta", delta: "half" });
        return res.end();
      }
      const text = fake.mode === "json" ? '{"verdict":"correct","score":1,"feedback":"Right: HTTP is HyperText Transfer Protocol."}' : "Hello, world!";
      for (const part of [text.slice(0, 5), text.slice(5)]) send({ type: "response.output_text.delta", delta: part });
      send({ type: "response.completed", response: { model: body.model, output: [{ type: "message", content: [{ type: "output_text", text }] }] } });
      return res.end();
    }
    json(404, { error: "not found" });
  });
  await new Promise<void>((res) => server.listen(0, "127.0.0.1", () => res()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  fake.base = base;
  fake.endpoints = chatGptEndpoints({
    authorize: `${base}/authorize`,
    token: `${base}/token`,
    issuer: "https://auth.openai.com",
    discovery: `${base}/.well-known/openid-configuration`,
    jwks: `${base}/jwks`,
    models: `${base}/v1/models`,
    responses: `${base}/v1/responses`,
  });
  fake.registerAuthorize = (authorizeUrl: string) => {
    const q = new URL(authorizeUrl).searchParams;
    fake.pending = {
      challenge: q.get("code_challenge") ?? "",
      nonce: q.get("nonce") ?? "",
      state: q.get("state") ?? "",
      redirectUri: q.get("redirect_uri") ?? "",
    };
  };
  fake.approve = (clientId: string) => {
    assert.ok(fake.pending, "call registerAuthorize first");
    const code = `code-${++serial}`;
    codes.set(code, { challenge: fake.pending!.challenge, nonce: fake.pending!.nonce, redirectUri: fake.pending!.redirectUri, clientId });
    return { code, state: fake.pending!.state };
  };
  fake.close = () => new Promise<void>((res) => server.close(() => res()));
  clearChatGptCaches();
  return fake;
}

const tempHome = () => mkdtempSync(join(tmpdir(), "etude-chatgpt-"));

/** Simulates the browser hitting the loopback callback; returns the completion page status. */
async function callback(session: ChatGptLoginSession, params: Record<string, string>): Promise<number> {
  const u = new URL(session.redirectUri);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const res = await fetch(u);
  await res.text();
  return res.status;
}

async function signIn(fake: Fake, home: string, clientId = "oaiapp_test") {
  const session = await beginChatGptLogin({ home, endpoints: fake.endpoints, timeoutMs: 5000 });
  fake.registerAuthorize(session.url);
  const { code, state } = fake.approve(clientId);
  assert.equal(await callback(session, { code, state, client_id: clientId }), 200);
  const creds = await session.wait;
  return { session, creds };
}

// ---------------------------------------------------------------------- tests

test("the authorize URL carries every documented parameter", () => {
  const url = new URL(
    buildAuthorizeUrl({
      redirectUri: "http://127.0.0.1:1455/auth/callback",
      state: "st",
      nonce: "no",
      challenge: "ch",
      hostId: "urn:uuid:11111111-1111-1111-1111-111111111111",
      clientId: "dynamic_agent_client",
      agentNameHint: "Etude",
    }),
  );
  assert.equal(url.origin + url.pathname, "https://auth.openai.com/api/accounts/authorize");
  const q = url.searchParams;
  assert.equal(q.get("client_id"), "dynamic_agent_client");
  assert.equal(q.get("agent_name_hint"), "Etude");
  assert.equal(q.get("ext_agent_host_id"), "urn:uuid:11111111-1111-1111-1111-111111111111");
  assert.equal(q.get("response_type"), "code");
  assert.equal(q.get("redirect_uri"), "http://127.0.0.1:1455/auth/callback");
  assert.equal(q.get("scope"), "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct");
  assert.equal(q.get("resource"), "https://api.openai.com/v1");
  assert.equal(q.get("state"), "st");
  assert.equal(q.get("nonce"), "no");
  assert.equal(q.get("code_challenge_method"), "S256");
  assert.equal(q.get("code_challenge"), "ch");

  const returning = new URL(
    buildAuthorizeUrl({
      redirectUri: "http://127.0.0.1:9/auth/callback",
      state: "s",
      nonce: "n",
      challenge: "c",
      hostId: "urn:uuid:11111111-1111-1111-1111-111111111111",
      clientId: "oaiapp_saved",
      idTokenHint: "id-token",
      emailHint: "user@example.com",
    }),
  ).searchParams;
  assert.equal(returning.get("client_id"), "oaiapp_saved");
  assert.equal(returning.get("agent_name_hint"), null);
  assert.equal(returning.get("id_token_hint"), "id-token");
  assert.equal(returning.get("login_hint"), "user@example.com");
});

test("sign-in exchanges the code, validates the ID token and stores 0600 credentials", async () => {
  const fake = await fakeOpenAi();
  const home = tempHome();
  try {
    const session = await beginChatGptLogin({ home, endpoints: fake.endpoints, timeoutMs: 5000 });
    fake.registerAuthorize(session.url);
    const q = new URL(session.url).searchParams;
    assert.equal(q.get("client_id"), "dynamic_agent_client");
    assert.equal(q.get("agent_name_hint"), "Etude");
    assert.match(q.get("ext_agent_host_id") ?? "", /^urn:uuid:[0-9a-f-]{36}$/);
    const { code, state } = fake.approve("oaiapp_test");
    assert.equal(await callback(session, { code, state, client_id: "oaiapp_test" }), 200);

    const creds = await session.wait;
    assert.equal(creds.email, "user@example.com");
    assert.equal(creds.client_id, "oaiapp_test");
    assert.equal(creds.subject, "user-abc");
    assert.equal(creds.plan_type, "plus");
    assert.ok(creds.scopes.includes(CHATGPT_PLAN_SCOPE));
    assert.equal(fake.tokens[0].grant, "authorization_code");

    const paths = chatGptPaths(home);
    if (process.platform !== "win32") {
      assert.equal(statSync(paths.credentials).mode & 0o777, 0o600);
      assert.equal(statSync(paths.hostId).mode & 0o777, 0o600);
    }
    const onDisk = JSON.parse(readFileSync(paths.credentials, "utf8"));
    assert.equal(onDisk.refresh_token, creds.refresh_token);
    assert.equal(onDisk.ext_agent_host_id, creds.ext_agent_host_id);

    const status = chatGptStatus(home);
    assert.equal(status.signedIn, true);
    assert.equal(status.plan, "enabled");

    // A later sign-in reuses the issued client id, drops the name hint and sends the hints.
    const again = await beginChatGptLogin({ home, endpoints: fake.endpoints, timeoutMs: 5000 });
    const q2 = new URL(again.url).searchParams;
    assert.equal(q2.get("client_id"), "oaiapp_test");
    assert.equal(q2.get("agent_name_hint"), null);
    // The URL is printed and opened, so it must not carry the retained ID token.
    assert.equal(q2.get("id_token_hint"), null);
    assert.equal(q2.get("login_hint"), "user@example.com");
    assert.equal(q2.get("ext_agent_host_id"), creds.ext_agent_host_id);
    again.cancel();
    await assert.rejects(again.wait, /cancelled/);
  } finally {
    await fake.close();
  }
});

test("the callback refuses a mismatched state and saves nothing", async () => {
  const fake = await fakeOpenAi();
  const home = tempHome();
  try {
    const session = await beginChatGptLogin({ home, endpoints: fake.endpoints, timeoutMs: 5000 });
    fake.registerAuthorize(session.url);
    const { code, state } = fake.approve("oaiapp_test");
    const status = await callback(session, { code, state: state + "x", client_id: "oaiapp_test" });
    assert.equal(status, 400);
    await assert.rejects(session.wait, (e: unknown) => e instanceof ChatGptError && e.code === "state_mismatch");
    assert.equal(readChatGptCredentials(home), null);
  } finally {
    await fake.close();
  }
});

test("a declined consent fails without exchanging the code", async () => {
  const fake = await fakeOpenAi();
  const home = tempHome();
  try {
    const session = await beginChatGptLogin({ home, endpoints: fake.endpoints, timeoutMs: 5000 });
    fake.registerAuthorize(session.url);
    const { state } = fake.approve("oaiapp_test");
    assert.equal(await callback(session, { error: "access_denied", state }), 400);
    await assert.rejects(session.wait, /declined/);
    assert.equal(fake.tokens.length, 0);
  } finally {
    await fake.close();
  }
});

test("ID token validation checks the signature, issuer, audience, expiry and nonce", async () => {
  const fake = await fakeOpenAi();
  const now = Math.floor(Date.now() / 1000);
  const base = { iss: "https://auth.openai.com", sub: "u1", aud: "oaiapp_test", exp: now + 600, iat: now, nonce: "nonce-1", email: "a@b.c" };
  const opts = { audience: "oaiapp_test", nonce: "nonce-1", jwksUrl: fake.endpoints.jwks, issuer: fake.endpoints.issuer };
  try {
    assert.equal((await verifyIdToken(fake.mint(base), opts)).sub, "u1");

    const tampered = fake.mint(base).split(".");
    tampered[1] = b64url(JSON.stringify({ ...base, sub: "someone-else" }));
    await assert.rejects(verifyIdToken(tampered.join("."), opts), /signature/);

    await assert.rejects(verifyIdToken(fake.mint({ ...base, aud: "oaiapp_other" }), opts), /another client/);
    await assert.rejects(verifyIdToken(fake.mint({ ...base, iss: "https://evil.example" }), opts), /issued by/);
    await assert.rejects(verifyIdToken(fake.mint({ ...base, exp: now - 3600 }), opts), /expired/);
    await assert.rejects(verifyIdToken(fake.mint({ ...base, nonce: "other" }), opts), /nonce/);
  } finally {
    await fake.close();
  }
});

test("refresh rotates the token pair once and clears credentials when the token is refused", async () => {
  const fake = await fakeOpenAi();
  const home = tempHome();
  try {
    const { creds } = await signIn(fake, home);
    const expire = () =>
      saveChatGptCredentials(home, {
        ...readChatGptCredentials(home)!,
        saved_at: new Date(Date.now() - 7200_000).toISOString(),
        expires_in: 3600,
        earliest_refresh_at: null,
      });
    expire();

    const [a, b] = await Promise.all([getChatGptCredentials(home, fake.endpoints), getChatGptCredentials(home, fake.endpoints)]);
    assert.equal(a.refresh_token, b.refresh_token);
    assert.notEqual(a.refresh_token, creds.refresh_token);
    assert.equal(fake.tokens.filter((t) => t.grant === "refresh_token").length, 1, "one refresh for two concurrent calls");

    // The old refresh token is spent; putting it back is a terminal error.
    expire();
    saveChatGptCredentials(home, { ...readChatGptCredentials(home)!, refresh_token: creds.refresh_token });
    await assert.rejects(getChatGptCredentials(home, fake.endpoints), (e: unknown) => e instanceof ChatGptError && e.code === "reauth_required");
    const cleared = readChatGptCredentials(home)!;
    assert.equal(cleared.access_token, null);
    assert.equal(cleared.refresh_token, null);
    assert.equal(cleared.needs_reauth, true);
    assert.equal(cleared.client_id, "oaiapp_test");
  } finally {
    await fake.close();
  }
});

test("logout revokes the session and keeps the registration", async () => {
  const fake = await fakeOpenAi();
  const home = tempHome();
  try {
    const { creds } = await signIn(fake, home);
    const out = await chatGptLogout(home, fake.endpoints);
    assert.equal(out.revoked, true);
    assert.ok(fake.revoked.has(creds.refresh_token!));
    const after = readChatGptCredentials(home)!;
    assert.equal(after.access_token, null);
    assert.equal(after.client_id, creds.client_id);
    assert.equal(after.email, creds.email);
    assert.equal(chatGptStatus(home).signedIn, false);
  } finally {
    await fake.close();
  }
});

test("a streamed Responses call returns the final text and sends the preview body", async () => {
  const fake = await fakeOpenAi();
  const home = tempHome();
  try {
    await signIn(fake, home);
    const out = await chatGptResponses({ home, model: "gpt-6.1-sol", instructions: "Grade it.", input: "## prompt\nHTTP?", endpoints: fake.endpoints });
    assert.equal(out.text, "Hello, world!");
    const body = fake.bodies[0];
    assert.equal(body.model, "gpt-6.1-sol");
    assert.equal(body.store, false);
    assert.equal(body.stream, true);
    assert.equal(body.instructions, "Grade it.");
    assert.equal(body.temperature, undefined);
    assert.equal(body.max_output_tokens, undefined);
    assert.deepEqual(body.input[0].content, [{ type: "input_text", text: "## prompt\nHTTP?" }]);

    await chatGptResponses({
      home,
      model: "gpt-6.1-sol",
      instructions: "Grade it.",
      input: "answer",
      image: "data:image/png;base64,iVBORw0KGgo=",
      endpoints: fake.endpoints,
    });
    assert.deepEqual(fake.bodies[1].input[0].content[1], { type: "input_image", image_url: "data:image/png;base64,iVBORw0KGgo=" });
  } finally {
    await fake.close();
  }
});

test("plan errors become plain messages", async () => {
  const fake = await fakeOpenAi();
  const home = tempHome();
  try {
    await signIn(fake, home);
    fake.mode = "usage-limit";
    await assert.rejects(chatGptResponses({ home, model: "m", instructions: "i", input: "x", endpoints: fake.endpoints }), /plan-sharing limit/i);
    fake.mode = "not-eligible";
    await assert.rejects(chatGptResponses({ home, model: "m", instructions: "i", input: "x", endpoints: fake.endpoints }), /Plus or Pro/);
    fake.mode = "no-completed";
    await assert.rejects(chatGptResponses({ home, model: "m", instructions: "i", input: "x", endpoints: fake.endpoints }), /ended without finishing/);
  } finally {
    await fake.close();
  }
});

test("the model list keeps only displayable models", async () => {
  const fake = await fakeOpenAi();
  const home = tempHome();
  try {
    await signIn(fake, home);
    assert.deepEqual(await listChatGptModels(home, fake.endpoints), [{ slug: "gpt-6.1-sol", displayName: "GPT-6.1 Sol" }]);
  } finally {
    await fake.close();
  }
});

test("grading with the ChatGPT plan is one call and needs no decision model", async () => {
  const fake = await fakeOpenAi();
  const home = tempHome();
  fake.mode = "json";
  const e = await Etude.open(":memory:", { home });
  try {
    const { creds } = await signIn(fake, home);
    assert.equal(creds.plan_type, "plus");
    const ai = {
      decision: null,
      feedback: { kind: "chatgpt" as const, model: "gpt-6.1-sol", baseUrl: fake.endpoints.responses, vision: true, timeoutMs: 10_000 },
      vision: null,
      autoFeedback: "never" as const,
      language: "English",
    };
    const ctx = {
      card: [{ label: "prompt", text: "What does HTTP stand for?" }],
      instructions: [],
      answerText: "hypertext transfer protocol",
      answerImage: null,
    };
    const v = await aiVerdict(ai, ctx, { home });
    assert.equal(v.verdict, "correct");
    assert.equal(v.score, 1);
    assert.match(v.feedback ?? "", /HyperText/);
    assert.equal(fake.bodies.length, 1, "verdict and feedback come from a single request");
  } finally {
    e.close();
    await fake.close();
  }
});

test("the CLI reports ChatGPT status without a database and resolves three-word commands", async () => {
  const home = tempHome();
  let out = "";
  let err = "";
  const code = await run(["settings", "chatgpt", "status"], {
    stdout: (s) => (out += s),
    stderr: (s) => (err += s),
    stdin: () => "",
    isTTY: false,
    env: { ETUDE_HOME: home },
  });
  assert.equal(code, 0, err);
  const body = JSON.parse(out);
  assert.equal(body.signedIn, false);
  assert.equal(body.plan, "none");
  assert.equal(body.hostId, null);
});

test("a credential file from another machine is adopted with a new host id", async () => {
  const fake = await fakeOpenAi();
  const laptop = tempHome();
  const server = tempHome();
  try {
    const { creds } = await signIn(fake, laptop);
    const imported = importChatGptCredentials(server, chatGptPaths(laptop).credentials);
    assert.equal(imported.signedIn, true);
    const onServer = readChatGptCredentials(server)!;
    assert.equal(onServer.client_id, creds.client_id);
    assert.equal(onServer.refresh_token, creds.refresh_token);
    assert.notEqual(onServer.ext_agent_host_id, creds.ext_agent_host_id);
    assert.equal(imported.hostId, onServer.ext_agent_host_id);
    if (process.platform !== "win32") assert.equal(statSync(chatGptPaths(server).credentials).mode & 0o777, 0o600);
    assert.equal(chatGptStatus(server).plan, "enabled");
    assert.throws(() => importChatGptCredentials(server, join(server, "missing.json")), /couldn't read/);
  } finally {
    await fake.close();
  }
});

test("the HTTP routes point a remote browser at the CLI", async () => {
  const home = tempHome();
  const e = await Etude.open(":memory:", { home });
  try {
    const app = createApp(e);
    const remote = await app.request("/api/chatgpt/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-host": "athanor.tailnet.example" },
      body: "{}",
    });
    assert.equal(remote.status, 200);
    const body = (await remote.json()) as any;
    assert.equal(body.remote, true);
    assert.equal(body.cli, "etude settings chatgpt login");

    const status = await app.request("/api/chatgpt/status", { headers: { "x-forwarded-host": "127.0.0.1:4610" } });
    const st = (await status.json()) as any;
    assert.equal(st.signedIn, false);
    assert.equal(st.login, null);
    assert.deepEqual(st.models, []);
  } finally {
    e.close();
  }
});

// ------------------------------------------------------- phone apps (native host)

/**
 * What the phone apps' EtudeAuth plugin does, in memory: HTTP that hands back the whole body as
 * text (like URLSession), a Keychain-like store, a listener whose callbacks the test pushes, and
 * a browser sheet that records the URL it was asked to open.
 */
function fakeNativeHost() {
  const store = new Map<string, string>();
  const queue: { path: string; query: string }[] = [];
  let waiter: { resolve: (v: { path: string; query: string }) => void; reject: (e: Error) => void } | null = null;
  let cancelled = false;
  const log: string[] = [];
  const opened: string[] = [];
  const drain = () => {
    if (!waiter) return;
    const w = waiter;
    if (queue.length) {
      waiter = null;
      w.resolve(queue.shift()!);
    } else if (cancelled) {
      waiter = null;
      w.reject(new ChatGptError("ChatGPT sign-in was cancelled", "cancelled"));
    }
  };
  const host: ChatGptNativeHost = {
    async http(req) {
      log.push(`${req.method} ${new URL(req.url).pathname}`);
      const res = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body });
      return { status: res.status, headers: Object.fromEntries(res.headers.entries()), body: await res.text() };
    },
    store: { read: (name) => store.get(name) ?? null, write: (name, text) => void store.set(name, text) },
    login: {
      async listen(port) {
        log.push(`listen ${port}`);
        cancelled = false;
        return { port };
      },
      next: () =>
        new Promise((resolve, reject) => {
          waiter = { resolve, reject };
          drain();
        }),
      async open(url) {
        opened.push(url);
      },
      async finish() {
        log.push("finish");
        cancelled = true;
        drain();
      },
    },
  };
  const hit = (path: string, params: Record<string, string> = {}) => {
    queue.push({ path, query: new URLSearchParams(params).toString() });
    drain();
  };
  /** The person taps Cancel on the sheet. */
  const cancel = () => {
    cancelled = true;
    drain();
  };
  return { host, store, log, opened, hit, cancel };
}

test("phone apps: sign-in runs on the app's own listener and browser sheet, tokens go to the secure store", async () => {
  const fake = await fakeOpenAi();
  const home = tempHome();
  const n = fakeNativeHost();
  setChatGptNativeHost(n.host);
  try {
    const session = await beginChatGptLogin({ home, endpoints: fake.endpoints, timeoutMs: 5000 });
    assert.equal(session.opened, true);
    assert.equal(session.redirectUri, "http://127.0.0.1:1455/auth/callback");
    assert.deepEqual(n.opened, [session.url], "the app opened the sign-in page itself");
    const q = new URL(session.url).searchParams;
    assert.equal(q.get("redirect_uri"), "http://127.0.0.1:1455/auth/callback");
    assert.equal(q.get("client_id"), "dynamic_agent_client");
    assert.match(q.get("ext_agent_host_id") ?? "", /^urn:uuid:[0-9a-f-]{36}$/);

    fake.registerAuthorize(session.url);
    const { code, state } = fake.approve("oaiapp_phone");
    n.hit("/favicon.ico");
    n.hit("/auth/callback", { code, state, client_id: "oaiapp_phone" });
    const creds = await session.wait;
    assert.equal(creds.client_id, "oaiapp_phone");
    assert.equal(creds.email, "user@example.com");
    assert.ok(n.log.includes("POST /token"), "the code exchange went through the native HTTP");
    assert.ok(n.log.includes("GET /jwks"), "the signing keys came through the native HTTP");
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(n.log.includes("finish"), "the listener and sheet were closed");

    // Nothing touched the WebView's files: both records are in the secure store.
    assert.equal(existsSync(chatGptPaths(home).credentials), false);
    assert.equal(existsSync(chatGptPaths(home).hostId), false);
    assert.equal(JSON.parse(n.store.get("chatgpt.json")!).refresh_token, creds.refresh_token);
    assert.equal(n.store.get("chatgpt-host-id")!.trim(), creds.ext_agent_host_id);
    assert.equal(chatGptStatus(home).signedIn, true);

    // Grading reads the whole SSE body at once (no streaming over the bridge) and still completes.
    const out = await chatGptResponses({ home, model: "gpt-6.1-sol", instructions: "be brief", input: "hi", endpoints: fake.endpoints });
    assert.equal(out.text, "Hello, world!");
    assert.deepEqual(await listChatGptModels(home, fake.endpoints), [{ slug: "gpt-6.1-sol", displayName: "GPT-6.1 Sol" }]);

    // Ask Etude goes through the native HTTP too (the WebView can't reach chatgpt.com).
    const before = n.log.filter((l) => l === "POST /v1/responses").length;
    const turn = await llmTurn({ provider: { kind: "chatgpt", model: "gpt-6.1-sol", baseUrl: fake.endpoints.responses }, home, system: "be brief", messages: [{ role: "user", content: "hi" }], tools: [] });
    assert.equal(turn.text, "Hello, world!");
    assert.equal(n.log.filter((l) => l === "POST /v1/responses").length, before + 1, "Ask Etude used the native HTTP");

    // Refresh rotates the stored refresh token in the secure store.
    const next = await refreshChatGpt(home, fake.endpoints);
    assert.notEqual(next.refresh_token, creds.refresh_token);
    assert.equal(JSON.parse(n.store.get("chatgpt.json")!).refresh_token, next.refresh_token);

    // A second sign-in on the phone reuses the issued client id and the same host id.
    const again = await beginChatGptLogin({ home, endpoints: fake.endpoints, timeoutMs: 5000 });
    const q2 = new URL(again.url).searchParams;
    assert.equal(q2.get("client_id"), "oaiapp_phone");
    assert.equal(q2.get("ext_agent_host_id"), creds.ext_agent_host_id);
    again.cancel();
    await assert.rejects(again.wait, (e: unknown) => e instanceof ChatGptError && e.code === "cancelled");
  } finally {
    setChatGptNativeHost(null);
    await fake.close();
  }
});

test("phone apps: Cancel on the sheet, a foreign state and a declined consent all fail cleanly", async () => {
  const fake = await fakeOpenAi();
  const home = tempHome();
  const n = fakeNativeHost();
  setChatGptNativeHost(n.host);
  try {
    const s1 = await beginChatGptLogin({ home, endpoints: fake.endpoints, timeoutMs: 5000 });
    n.cancel();
    await assert.rejects(s1.wait, (e: unknown) => e instanceof ChatGptError && e.code === "cancelled");
    assert.equal(n.store.get("chatgpt.json"), undefined);

    const s2 = await beginChatGptLogin({ home, endpoints: fake.endpoints, timeoutMs: 5000 });
    n.hit("/auth/callback", { code: "x", state: "not-ours", client_id: "oaiapp_phone" });
    await assert.rejects(s2.wait, (e: unknown) => e instanceof ChatGptError && e.code === "state_mismatch");

    const s3 = await beginChatGptLogin({ home, endpoints: fake.endpoints, timeoutMs: 5000 });
    n.hit("/auth/callback", { state: new URL(s3.url).searchParams.get("state")!, error: "access_denied" });
    await assert.rejects(s3.wait, (e: unknown) => e instanceof ChatGptError && e.code === "access_denied" && /declined/.test(e.message));
    assert.equal(n.store.get("chatgpt.json"), undefined);
    assert.equal(fake.tokens.length, 0, "no code exchange happened");
  } finally {
    setChatGptNativeHost(null);
    await fake.close();
  }
});

test("phone apps: a native timeout is reported as a timeout", async () => {
  const home = tempHome();
  const n = fakeNativeHost();
  n.store.set("chatgpt.json", JSON.stringify({ email: "a@b.c", issuer: "https://auth.openai.com", subject: "s", client_id: "c", ext_agent_host_id: "urn:uuid:x", id_token: null, access_token: "at", refresh_token: "rt", token_type: "Bearer", expires_in: 3600, scopes: [CHATGPT_PLAN_SCOPE], saved_at: new Date().toISOString() }));
  n.host.http = async () => {
    throw new ChatGptError("the request timed out", "timeout");
  };
  setChatGptNativeHost(n.host);
  try {
    await assert.rejects(chatGptResponses({ home, model: "m", instructions: "i", input: "x", timeoutMs: 50 }), (e: unknown) => e instanceof ChatGptError && e.code === "timeout");
  } finally {
    setChatGptNativeHost(null);
  }
});

test("phone apps: the login route opens the app's sheet instead of sending the person to the CLI", async () => {
  const home = tempHome();
  const n = fakeNativeHost();
  setChatGptNativeHost(n.host);
  const e = await Etude.open(":memory:", { home });
  try {
    const app = createApp(e);
    // The worker's requests carry no Host header at all.
    const res = await app.request("/api/chatgpt/login", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const body = (await res.json()) as any;
    assert.equal(body.remote, undefined);
    assert.equal(body.pending, true);
    assert.equal(body.opened, true);
    assert.equal(n.opened.length, 1);
    assert.match(n.opened[0], /^https:\/\/auth\.openai\.com\/api\/accounts\/authorize\?/);
    const st = (await (await app.request("/api/chatgpt/status")).json()) as any;
    assert.equal(st.login.state, "pending");
    n.cancel();
    await new Promise((r) => setTimeout(r, 20));
    const after = (await (await app.request("/api/chatgpt/status")).json()) as any;
    assert.equal(after.login.state, "error");
  } finally {
    setChatGptNativeHost(null);
    e.close();
  }
});

test("reauth and not-signed-in errors avoid raw CLI commands in UI-facing messages", async () => {
  const home = tempHome();
  await assert.rejects(
    getChatGptCredentials(home),
    (e: unknown) => e instanceof ChatGptError && e.code === "not_signed_in" && !/etude settings chatgpt/.test(e.message),
  );
  saveChatGptCredentials(home, {
    email: "a@b.c",
    issuer: "https://auth.openai.com",
    subject: "sub",
    client_id: "cid",
    ext_agent_host_id: "urn:uuid:00000000-0000-0000-0000-000000000000",
    id_token: null,
    access_token: null,
    refresh_token: null,
    token_type: "Bearer",
    expires_in: 3600,
    scopes: [],
    saved_at: new Date().toISOString(),
    earliest_refresh_at: null,
    plan_type: null,
    needs_reauth: true,
  });
  await assert.rejects(
    getChatGptCredentials(home),
    (e: unknown) => e instanceof ChatGptError && e.code === "reauth_required" && !/etude settings chatgpt/.test(e.message),
  );
  assert.doesNotMatch(failureMessage({ status: 401 }), /etude settings chatgpt/);
  assert.doesNotMatch(failureMessage({ code: "subscription_sharing_invalid_user" }), /etude settings chatgpt/);
});

test("POST /api/chatgpt/cancel and login { restart: true } cleanly cancel an in-flight sign-in", async () => {
  const home = tempHome();
  const n = fakeNativeHost();
  setChatGptNativeHost(n.host);
  const e = await Etude.open(":memory:", { home });
  try {
    const app = createApp(e);
    const first = (await (await app.request("/api/chatgpt/login", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json()) as any;
    assert.equal(first.pending, true);
    assert.equal(n.opened.length, 1);

    const restart = (await (await app.request("/api/chatgpt/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ restart: true }) })).json()) as any;
    assert.equal(restart.pending, true);
    assert.equal(n.opened.length, 2);
    assert.notEqual(restart.url, first.url);

    const cancelRes = await app.request("/api/chatgpt/cancel", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(cancelRes.status, 200);
    const cancelled = (await cancelRes.json()) as any;
    assert.equal(cancelled.cancelled, true);
    assert.equal(cancelled.login, null);
    assert.ok(n.log.includes("finish"));
  } finally {
    setChatGptNativeHost(null);
    e.close();
  }
});
