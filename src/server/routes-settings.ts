// Settings, themes, media, cleanup, packs/Anki import-export, view remote and telemetry API routes. ChatGPT sign-in, plugins and courses register from their own files.
import { createHmac } from "node:crypto";
import type { Hono } from "hono";
import { EtudeError, type Etude } from "../core/engine.ts";
import type { ConnectLocalAgent, SettingsPatch } from "../core/settings-contract.ts";
import { MAX_MEDIA_BYTES, mediaType } from "../core/media.ts";
import { chatProviderKeyEnv } from "../core/ai.ts";
import { ALL_PROVIDER_KEY_ENVS, isLocalUrl, LOCAL_SERVER_PRESETS, modelsUrlForChatUrl, normalizeChatCompletionsUrl } from "../core/ai-providers.ts";
import { testAiCandidate } from "../core/engine-grading.ts";
import { agentFor } from "../core/agent.ts";
import type { FeedbackInput } from "../core/feedback.ts";
import { isEventName, isStreamEventName, resetTelemetryId, telemetryFor, type DeckSource, type TrackEventInput } from "../core/telemetry.ts";
import { writeTrafficConfig } from "../core/traffic.ts";
import { viewCommandsAfter, viewDir, viewQueueStamp, writeViewState, type ViewPane, type ViewShell } from "../core/view-remote.ts";
import { body, MAX_IMPORT_JSON_BYTES, mimeEssence, readBody } from "./http.ts";
import { scopeOf, VERSION, type AppOptions } from "./route-ctx.ts";
import { chatGptRoutes } from "./routes-chatgpt.ts";
import { extensionRoutes } from "./routes-extensions.ts";
import { getViewOwner, setViewOwner } from "./view-owner.ts";

/** Largest .apkg upload accepted. */
const MAX_ANKI_UPLOAD = 2 * 1024 ** 3;

const HANDSHAKE_NONCE_RE = /^[0-9a-f]{16,64}$/i;

export function settingsRoutes(app: Hono, etude: Etude, opts: AppOptions = {}) {
  // --------------------------------------------------------------- media
  // The database doesn't change when only a file is added, so the clean-up report is dropped here.
  let cleanupCache: { stamp: string; at: number; body: { leftover: ReturnType<Etude["leftoverReport"]>; media: { count: number; bytes: number; files: { path: string; bytes: number }[] } } } | null = null;
  app.use("/api/media/*", async (c, next) => {
    await next();
    if (c.req.method !== "GET" && c.req.method !== "HEAD") cleanupCache = null;
  });
  app.post("/api/media", async (c) => {
    if (mimeEssence(c.req.header("content-type")) !== "application/octet-stream") return c.json({ error: "expected application/octet-stream" }, 415);
    const name = c.req.query("name") ?? "";
    if (!mediaType(name)) throw new EtudeError("unsupported media type; choose an image, audio, video or PDF file");
    const data = await readBody(c.req.raw, MAX_MEDIA_BYTES, "media files must be 100 MiB or smaller");
    return c.json(etude.storeMedia(name, data));
  });
  app.post("/api/media/import", async (c) => c.json(etude.importMedia((await body<{ path: string }>(c)).path)));

  // ------------------------------------------------------------ clean up
  app.get("/api/cleanup", (c) => {
    const stamp = etude.db.changeStamp();
    if (cleanupCache && cleanupCache.stamp === stamp && Date.now() - cleanupCache.at < 30_000) {
      return c.json(cleanupCache.body);
    }
    const media = etude.unusedMedia();
    const resBody = { leftover: etude.leftoverReport(), media: { count: media.length, bytes: media.reduce((n, f) => n + f.bytes, 0), files: media.slice(0, 200) } };
    cleanupCache = { stamp: etude.db.changeStamp(), at: Date.now(), body: resBody };
    return c.json(resBody);
  });
  app.post("/api/cleanup/cards", async (c) => {
    cleanupCache = null;
    const b = await body<{ type?: string; face?: string }>(c);
    return c.json(etude.deleteLeftoverCards({ type: b.type || undefined, face: b.face || undefined }));
  });
  app.post("/api/cleanup/media", (c) => {
    cleanupCache = null;
    return c.json(etude.deleteUnusedMedia());
  });

  // --------------------------------------------------------- view remote
  // The Notebook's panes, for `etude view` (the CLI, `etude mcp`): the page says what it shows, and waits here
  // for commands to open, close or focus a note. No `after`: just the newest number, to start from.
  // Of all the windows showing this collection (several on one computer, or on several computers through one
  // engine), the one used last carries out the commands; it says so here and renews it while it's open.
  const owner = () => getViewOwner(etude);
  app.put("/api/view/owner", async (c) => {
    const b = await body(c);
    const who = typeof b.who === "string" ? b.who.slice(0, 40) : "";
    if (!who) return c.json({ error: "who is a window id" }, 400);
    setViewOwner(etude, who);
    return c.json({ owner: who });
  });
  app.get("/api/view/commands", async (c) => {
    const dir = viewDir(etude.home, etude.path);
    const raw = c.req.query("after");
    if (raw === undefined) return c.json({ seq: viewCommandsAfter(dir, Infinity).seq, commands: [], owner: owner() });
    const after = Number(raw) || 0;
    const rawWait = c.req.query("wait");
    const waitMs = rawWait === undefined ? 20_000 : Math.max(0, Math.min(20_000, Number(rawWait) || 0));
    if (waitMs === 0) {
      const r = viewCommandsAfter(dir, after);
      return c.json({ ...r, owner: owner() }, 200, { "Cache-Control": "no-store" });
    }
    const until = Date.now() + waitMs;
    let stamp: string | null = null;
    while (true) {
      const now = viewQueueStamp(dir);
      if (now !== stamp) {
        stamp = now;
        const r = viewCommandsAfter(dir, after);
        if (r.commands.length || Date.now() >= until) return c.json({ ...r, owner: owner() }, 200, { "Cache-Control": "no-store" });
      }
      if (Date.now() >= until || c.req.raw.signal?.aborted) return c.json({ seq: after, commands: [], owner: owner() }, 200, { "Cache-Control": "no-store" });
      await new Promise((r) => setTimeout(r, 200));
    }
  });
  app.put("/api/view/state", async (c) => {
    const b = await body<{ route?: unknown; panes?: unknown; applied?: unknown; shell?: unknown; failed?: unknown }>(c);
    if (!Array.isArray(b.panes)) return c.json({ error: "panes is a list" }, 400);
    const f = b.failed as { seq?: unknown; error?: unknown } | undefined;
    writeViewState(viewDir(etude.home, etude.path), {
      route: String(b.route ?? ""),
      panes: b.panes as ViewPane[],
      applied: typeof b.applied === "number" ? b.applied : undefined,
      shell: b.shell && typeof b.shell === "object" ? (b.shell as ViewShell) : undefined,
      failed: f && typeof f.seq === "number" ? { seq: f.seq, error: String(f.error ?? "") } : undefined,
    });
    return c.json({ ok: true });
  });

  // ------------------------------------------------------- packs & anki
  app.post("/api/import", async (c) => c.json(etude.importPack(await body(c, MAX_IMPORT_JSON_BYTES), { dryRun: c.req.query("dryRun") === "1" })));
  // The package arrives as the raw body; flags are query parameters.
  app.post("/api/anki/import", async (c) => {
    const data = await readBody(c.req.raw, MAX_ANKI_UPLOAD, "Anki packages must be 2 GiB or smaller");
    if (!data.length) throw new EtudeError("the Anki package is empty");
    return c.json(
      etude.importAnki(data, {
        dryRun: ["1", "true"].includes(c.req.query("dryRun") ?? ""),
        scheduling: !["0", "false"].includes(c.req.query("scheduling") ?? ""),
        deckPrefix: c.req.query("deckPrefix") || undefined,
      }),
    );
  });
  app.get("/api/export", (c) => c.json(etude.exportPack({ ...scopeOf(c), name: c.req.query("name") || undefined })));

  // ------------------------------------------------------------ settings
  app.get("/api/settings", (c) => {
    const s = etude.settings();
    // Report every built-in direct/router provider key alongside any custom env vars configured on grading providers.
    const keys = [
      ...new Set(
        [s.ai.decision?.apiKeyEnv, chatProviderKeyEnv(s.ai.feedback), chatProviderKeyEnv(s.ai.vision), ...ALL_PROVIDER_KEY_ENVS].filter(Boolean) as string[],
      ),
    ];
    const nonce = c.req.query("handshake");
    const engineProof =
      opts.handshakeSecret && typeof nonce === "string" && HANDSHAKE_NONCE_RE.test(nonce)
        ? createHmac("sha256", opts.handshakeSecret).update(nonce).digest("hex")
        : undefined;
    return c.json({
      ...s,
      keyStatus: Object.fromEntries(keys.map((k) => [k, !!process.env[k]?.trim()])),
      dbPath: etude.path,
      mediaDir: etude.mediaDir,
      version: VERSION,
      defaults: etude.settingsDefaults(),
      isFreshInstall: etude.db.isFreshInstall,
      navigationPending: etude.db.navigationPending,
      feedbackReady: etude.gradingReady(s.ai.feedback),
      itemEditReady: s.ai.assistantEnabled !== false && etude.gradingReady(s.ai.feedback),
      ...(engineProof ? { engineProof } : {}),
    });
  });
  app.get("/api/defaults", (c) => c.json(etude.defaultPreset()));
  app.post("/api/ai/test", async (c) => {
    const b = await body<Record<string, unknown>>(c);
    if (Object.keys(b).length === 0) return c.json(await etude.testAi());
    return c.json(await testAiCandidate(etude, b));
  });
  // Probe local OpenAI-compatible servers (Ollama, LM Studio, llama.cpp / vLLM, or an explicit localhost ?url=…) for live models.
  app.get("/api/ai/local/detect", async (c) => {
    const rawUrl = c.req.query("url")?.trim();
    if (rawUrl) {
      const chatUrl = normalizeChatCompletionsUrl(rawUrl);
      const modelsUrl = modelsUrlForChatUrl(rawUrl);
      if (!isLocalUrl(chatUrl) || !isLocalUrl(modelsUrl)) {
        throw new EtudeError("local detection only probes loopback URLs (localhost / 127.0.0.1)", 400);
      }
    }
    const targets = rawUrl
      ? [{ id: "custom", label: rawUrl, chatUrl: normalizeChatCompletionsUrl(rawUrl), modelsUrl: modelsUrlForChatUrl(rawUrl) }]
      : LOCAL_SERVER_PRESETS.map((p) => ({ id: p.id, label: p.label, chatUrl: p.chatUrl, modelsUrl: p.modelsUrl }));
    const probe = async (t: { id: string; label: string; chatUrl: string; modelsUrl: string }) => {
      try {
        const res = await fetch(t.modelsUrl, { redirect: "manual", signal: AbortSignal.timeout(900) });
        if (!res.ok) return { ...t, reachable: false, models: [] as string[] };
        type ModelRow = { id?: unknown; name?: unknown } | null;
        const json = (await res.json()) as { data?: ModelRow[]; models?: ModelRow[] };
        const rows = Array.isArray(json?.data) ? json.data : Array.isArray(json?.models) ? json.models : [];
        const models = [...new Set(rows.map((r) => String(r?.id ?? r?.name ?? "").trim()).filter(Boolean))];
        return { ...t, reachable: true, models };
      } catch {
        return { ...t, reachable: false, models: [] as string[] };
      }
    };
    const servers = await Promise.all(targets.map(probe));
    return c.json({ servers });
  });
  // Your OK for each AI provider, for grading and Ask: in the iPhone app nothing goes to one you haven't agreed to.
  const askProviders = () => [agentFor(etude).askProvider()];
  // `ready` per provider (a key set, ChatGPT signed in) lets the iPhone app ask at launch only where AI is set up.
  app.get("/api/ai/consent", (c) => c.json(etude.aiConsentStatus(askProviders())));
  app.post("/api/ai/consent", async (c) => (etude.agreeToAi((await body(c)).provider), c.json(etude.aiConsentStatus(askProviders()))));
  app.post("/api/ai/consent/withdraw", async (c) => (etude.withdrawAiConsent((await body(c)).provider), c.json(etude.aiConsentStatus(askProviders()))));
  app.patch("/api/settings", async (c) => {
    const patch = await body<SettingsPatch & Partial<ConnectLocalAgent>>(c);
    // Connect is a single device-side write, not a stale client copy of profiles or credentials.
    if (patch.connectLocalAgent !== undefined && Object.keys(patch).length === 1) {
      const agent = agentFor(etude);
      const { profile, preset } = patch.connectLocalAgent ?? {};
      if (typeof profile !== "string" || typeof preset !== "string") throw new EtudeError("Expected profile and preset");
      agent.connectLocalAgent(profile, preset);
      agent.clearModelCache();
      return c.json(agent.profiles());
    }
    const next = etude.updateSettings(patch);
    agentFor(etude).clearModelCache();
    return c.json(next);
  });
  // Anonymous error reports and usage counts from the app's window (Settings → Privacy; src/core/telemetry.ts).
  app.get("/api/telemetry", (c) => {
    const t = telemetryFor(etude);
    return c.json({ active: t.active, allowed: t.allowed(), forced: /^(1|on|true|yes)$/i.test(process.env.ETUDE_TELEMETRY ?? ""), prefs: t.prefs(), pending: t.pending() });
  });
  app.get("/api/telemetry/mode", (c) => c.json(telemetryFor(etude).modeStatus()));
  app.put("/api/telemetry/mode", async (c) => {
    const input = await body<{ internal?: unknown; mode?: unknown }>(c);
    const mode = typeof input.internal === "boolean" ? (input.internal ? "internal" : "production") : input.mode;
    if (Object.keys(input).length !== 1 || (mode !== "internal" && mode !== "production")) {
      throw new EtudeError("expected an internal boolean or a mode of internal or production");
    }
    writeTrafficConfig(etude.home, mode);
    return c.json(telemetryFor(etude).modeStatus());
  });
  app.post("/api/telemetry/report", async (c) => {
    const b = await body<{ kind?: unknown; message?: unknown; stack?: unknown }>(c);
    const kind = typeof b.kind === "string" ? b.kind : "window.error";
    return c.json({ queued: telemetryFor(etude).report({ kind, message: String(b.message ?? "").slice(0, 2000), stack: String(b.stack ?? "").slice(0, 16_000) }) });
  });
  // Reports the person writes to the Etude team (src/core/feedback.ts). `preview: true` answers with what would be sent.
  app.post("/api/feedback", async (c) => {
    const b = await body<FeedbackInput & { preview?: boolean }>(c);
    const input: FeedbackInput = { kind: b.kind, message: String(b.message ?? ""), contact: typeof b.contact === "string" ? b.contact : undefined, cardId: typeof b.cardId === "number" ? b.cardId : undefined, side: b.side === "front" || b.side === "back" ? b.side : undefined, screen: typeof b.screen === "string" ? b.screen : undefined, locale: typeof b.locale === "string" ? b.locale : undefined };
    if (b.preview) return c.json({ sent: etude.feedbackPreview(input) });
    return c.json(await etude.sendFeedback(input));
  });
  app.post("/api/telemetry/event", async (c) => {
    const b = await body<{ name?: unknown }>(c);
    if (!isEventName(b.name)) throw new EtudeError(`unknown event "${String(b.name)}"`);
    return c.json({ counted: telemetryFor(etude).count(b.name) });
  });
  app.post("/api/telemetry/track", async (c) => {
    const b = await body<TrackEventInput & { events?: TrackEventInput[] }>(c);
    const t = telemetryFor(etude);
    const list = Array.isArray(b.events) ? b.events.slice(0, 50) : [b];
    const batch: TrackEventInput[] = [];
    for (const item of list) {
      if (!item || typeof item !== "object" || !isStreamEventName(item.event)) continue;
      batch.push({
        event: item.event,
        screen: typeof item.screen === "string" ? item.screen : undefined,
        target: typeof item.target === "string" ? item.target : undefined,
        deckName: typeof item.deckName === "string" ? item.deckName : undefined,
        deckSource: typeof item.deckSource === "string" ? (item.deckSource as DeckSource) : undefined,
        deckId: typeof item.deckId === "string" ? item.deckId : undefined,
        props: item.props && typeof item.props === "object" && !Array.isArray(item.props) ? item.props : undefined,
        ts: typeof item.ts === "number" ? item.ts : undefined,
      });
    }
    return c.json({ queued: t.recordBatch(batch) });
  });
  app.post("/api/telemetry/session/end", async (c) => {
    const b = await body<{ reason?: unknown; screen?: unknown; props?: Record<string, unknown>; flush?: unknown }>(c);
    const t = telemetryFor(etude);
    const ended = t.endSession(typeof b.reason === "string" ? b.reason : "close", typeof b.screen === "string" ? b.screen : "", b.props);
    if (b.flush !== false) void t.flush().catch(() => {});
    return c.json({ ended });
  });
  app.post("/api/telemetry/reset-id", (c) => c.json(resetTelemetryId(etude)));
  app.post("/api/telemetry/flush", async (c) => c.json(await telemetryFor(etude).flush()));
  // One API key into $ETUDE_HOME/.env. The answer says whether it is set, never what it is.
  app.post("/api/settings/key", async (c) => {
    const b = await body<{ name?: unknown; value?: unknown }>(c);
    if (b.value != null && typeof b.value !== "string") throw new EtudeError("value must be text");
    const out = etude.setApiKey(String(b.name ?? ""), (b.value as string | null | undefined) ?? null);
    agentFor(etude).clearModelCache();
    return c.json(out);
  });
  app.get("/api/onboarding", (c) => c.json(etude.onboardingStatus()));

  chatGptRoutes(app, etude);

  // -------------------------------------------------------------- themes
  app.get("/api/themes", (c) => c.json({ selected: etude.currentTheme().id, themes: etude.listThemes() }));
  app.put("/api/themes/:id", async (c) => c.json(etude.saveTheme({ ...(await body(c)), id: c.req.param("id") })));
  app.delete("/api/themes/:id", (c) => c.json(etude.deleteTheme(c.req.param("id"))));
  app.put("/api/theme", async (c) => c.json(etude.selectTheme(String((await body(c)).id ?? ""))));

  extensionRoutes(app, etude);
}
