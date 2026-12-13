// Agent routes: models, conversations, profiles, harnesses, controls, attachments, shown files, SSE turns, and permissions.
import type { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { statSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EtudeError, type Etude } from "../core/engine.ts";
import { aiProviderId, aiProviderName } from "../core/ai.ts";
import { HARNESS_PRESETS, type HarnessPresetId } from "../core/agent-profiles.ts";
import { agentFor, AgentError, AGENT_MAX_ATTACHMENT_BYTES, cleanView, type AgentEvent } from "../core/agent.ts";
import { probeLocalProgress } from "../core/local-progress.ts";
import { body, readBody } from "./http.ts";
import { fileReadableStream, sendFile } from "./route-ctx.ts";

/** Per-range and whole-file caps for agent-shown files, matching `folders.ts`. */
const SHOWN_RANGE_CHUNK = 8 * 1024 * 1024;
const SHOWN_MAX_WHOLE = 256 * 1024 * 1024;

export function agentRoutes(app: Hono, etude: Etude) {
  const agent = agentFor(etude);

  app.get("/api/agent/readiness", (c) => {
    const { conversation, profile, model, harness } = c.req.query();
    return c.json(agent.readiness(conversation || null, profile || null, model || null, harness || null), 200, { "Cache-Control": "no-store" });
  });
  app.get("/api/agent/models", async (c) => c.json(await agent.models(c.req.query("force") === "1")));
  app.get("/api/agent/local-progress", async (c) => {
    agent.assertEnabled();
    const ai = etude.settings().ai;
    const localUrl = ai?.localUrl?.trim() || (ai?.feedback?.kind === "openai-chat" ? ai.feedback.url : undefined);
    c.header("Cache-Control", "no-store");
    return c.json(await probeLocalProgress({ model: c.req.query("model") || null, localUrl }));
  });
  app.get("/api/agent/conversations/search", (c) => c.json({ results: agent.searchConversations(c.req.query("q") ?? "") }));
  app.get("/api/agent/conversations", (c) => {
    const conversations = agent.listConversations();
    const bg = new Set(agent.backgroundConversationIds());
    return c.json({
      conversations,
      running: conversations.filter((x) => agent.runningTurn(x.id)).map((x) => x.id),
      background: conversations.filter((x) => bg.has(x.id)).map((x) => x.id),
    });
  });
  app.post("/api/agent/conversations", async (c) => {
    const b = await body(c);
    return c.json(agent.createConversation(b.model ?? null, typeof b.profile === "string" ? b.profile : null, typeof b.cwd === "string" ? b.cwd : null));
  });
  app.post("/api/agent/cwd/check", async (c) => {
    const b = await body(c);
    return c.json({ path: agent.checkCwd(typeof b.path === "string" ? b.path : "") });
  });
  // Agent profiles (who you talk to). The server is the user's own app; the assistant goes through the CLI guard.
  app.get("/api/agent/profiles", async (c) => c.json(agent.profiles()));
  app.post("/api/agent/profiles", async (c) => {
    const b = await body(c);
    const p = b.duplicate ? etude.duplicateAgentProfile(String(b.duplicate), b.name) : etude.addAgentProfile(b, { makeDefault: !!b.makeDefault });
    return c.json({ ...(agent.profiles()), created: p.id });
  });
  app.patch("/api/agent/profiles/:id", async (c) => {
    etude.editAgentProfile(c.req.param("id"), await body(c));
    return c.json(agent.profiles());
  });
  app.delete("/api/agent/profiles/:id", async (c) => {
    etude.removeAgentProfile(c.req.param("id"));
    return c.json(agent.profiles());
  });
  app.post("/api/agent/profiles/:id/default", async (c) => {
    etude.setDefaultAgentProfile(c.req.param("id"));
    return c.json(agent.profiles());
  });
  // The brain picked on an agent's card; Hermes and other agents get the card's own entry in this device's ai.agents.
  app.put("/api/agent/profiles/:id/brain", async (c) => {
    etude.setAgentBrain(c.req.param("id"), await body(c));
    return c.json(agent.profiles());
  });
  // Harnesses an external profile can switch between in the chat message box (Hermes, Antigravity, Claude Code, Codex, Gemini CLI).
  app.put("/api/agent/profiles/:id/harnesses", async (c) => {
    const b = await body(c);
    if (typeof b.default === "string" && (HARNESS_PRESETS as readonly string[]).includes(b.default)) {
      etude.setDefaultAgentHarness(c.req.param("id"), b.default as HarnessPresetId, { hermesProfile: typeof b.hermesProfile === "string" ? b.hermesProfile : undefined });
    } else if (typeof b.toggle === "string" && (HARNESS_PRESETS as readonly string[]).includes(b.toggle)) {
      etude.toggleAgentHarness(c.req.param("id"), b.toggle as HarnessPresetId, { enabled: !!b.enabled, hermesProfile: typeof b.hermesProfile === "string" ? b.hermesProfile : undefined });
    } else if (Array.isArray(b.harnesses)) {
      etude.setAgentHarnesses(c.req.param("id"), b.harnesses);
    } else {
      throw new EtudeError(`give { toggle: '${HARNESS_PRESETS.join("'|'")}', enabled }, { default: '...' } or { harnesses: [...] }`, 400);
    }
    return c.json(agent.profiles());
  });
  app.get("/api/agent/hermes", (c) => c.json(agent.hermes(), 200, { "Cache-Control": "no-store" }));
  app.get("/api/agent/conversations/:id", (c) => {
    const id = c.req.param("id");
    const chat = c.req.query("compact") === "1" ? agent.compactConversation(id) : agent.conversation(id);
    return c.json({ ...chat, running: agent.runningTurn(id), tasks: agent.backgroundTasks(id) });
  });
  app.get("/api/agent/conversations/:id/messages/:message/work", (c) => {
    const items = agent.messageWork(c.req.param("id"), Number(c.req.param("message")), c.req.query("created"));
    return c.json({ items }, 200, { "Cache-Control": "no-store" });
  });
  app.get("/api/agent/tasks", (c) => {
    const raw = c.req.query("ids") ?? "";
    const ids = [...new Set(raw.split(",").map((s) => s.trim()).filter(Boolean))].slice(0, 50);
    const tasks: Record<string, ReturnType<typeof agent.backgroundTasks>> = {};
    for (const id of ids) {
      if (!agent.hasConversation(id)) continue;
      tasks[id] = agent.backgroundTasks(id);
    }
    return c.json({ tasks }, 200, { "Cache-Control": "no-store" });
  });
  app.get("/api/agent/conversations/:id/tasks", (c) => {
    const id = c.req.param("id");
    agent.conversationMeta(id);
    return c.json({ tasks: agent.backgroundTasks(id) });
  });
  app.get("/api/agent/conversations/:id/tasks/events", (c) => {
    const id = c.req.param("id");
    agent.conversationMeta(id);
    return streamSSE(c, async (sse) => {
      const queue: unknown[] = [];
      let wake: (() => void) | null = null;
      let gone = false;
      const stop = agent.followTasks(id, (tasks) => {
        queue.push({ type: "tasks", tasks });
        wake?.();
      });
      sse.onAbort(() => {
        gone = true;
        wake?.();
      });
      try {
        while (!gone) {
          while (queue.length && !gone) {
            const ev = queue.shift()!;
            await sse.writeSSE({ event: "tasks", data: JSON.stringify(ev) });
          }
          if (gone) break;
          const woke = await new Promise<boolean>((r) => {
            const t = setTimeout(() => r(false), 25_000);
            t.unref?.();
            wake = () => (clearTimeout(t), r(true));
          });
          wake = null;
          if (!woke && !gone) await sse.write(": ping\n\n");
        }
      } catch {
        // Window closed.
      } finally {
        stop();
      }
    });
  });
  app.delete("/api/agent/conversations/:id", async (c) => c.json(await agent.deleteConversation(c.req.param("id"))));
  app.patch("/api/agent/conversations/:id", async (c) => {
    const b = await body(c);
    if (typeof b.model === "string") agent.setConversationModel(c.req.param("id"), b.model);
    if (typeof b.title === "string") agent.renameConversation(c.req.param("id"), b.title);
    if (typeof b.pinned === "boolean") agent.pinConversation(c.req.param("id"), b.pinned);
    if (b.cwd === null || typeof b.cwd === "string") agent.setConversationCwd(c.req.param("id"), b.cwd);
    return c.json(agent.conversation(c.req.param("id")));
  });
  // A chat's pickers besides who it's with (model, effort, speed) and how full its context is. `warm=1` may start the agent to ask.
  app.post("/api/agent/controls/refresh", async (c) => c.json(await agent.refreshControls(c.req.query("conv") || null, c.req.query("profile") || null)));
  app.get("/api/agent/controls", async (c) => c.json(await agent.controls(c.req.query("conv") || null, c.req.query("profile") || null, c.req.query("warm") === "1", c.req.query("harness") || null)));
  app.put("/api/agent/conversations/:id/controls/:control", async (c) => {
    const b = await body(c);
    return c.json(await agent.setControl(c.req.param("id"), c.req.param("control"), String(b.value ?? ""), b.confirmed === true));
  });
  app.post("/api/agent/conversations/:id/attachments", async (c) => {
    const id = c.req.param("id");
    const name = c.req.query("name") ?? "file";
    const data = await readBody(c.req.raw, AGENT_MAX_ATTACHMENT_BYTES, "attachments must be 50 MB or smaller");
    const meta = agent.addAttachment(id, name, data);
    return c.json(await agent.prepareAttachment(id, meta.id));
  });
  app.get("/api/agent/conversations/:id/attachments/:att", (c) => {
    const m = agent.attachment(c.req.param("id"), c.req.param("att"));
    return sendFile(c, m.path, { mime: m.mime, headers: { "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox" } });
  });
  // A file on this computer that a reply pointed at. Served as data only: `sandbox` keeps an SVG or anything
  // else opened on its own from running as the app.
  app.get("/api/agent/conversations/:id/shown", (c) => {
    const m = agent.shownFile(c.req.param("id"), c.req.query("path") ?? "", Number(c.req.query("m")) || undefined);
    const size = statSync(m.path).size;
    const headers: Record<string, string> = { "Content-Type": m.mime, "Cache-Control": "private, max-age=3600", "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'", "X-Content-Type-Options": "nosniff", "Accept-Ranges": "bytes" };
    // Audio and video ask for ranges to seek.
    const range = /^bytes=(\d*)-(\d*)$/.exec(c.req.header("range") ?? "");
    if (range && (range[1] || range[2]) && size > 0) {
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const rawEnd = range[1] && range[2] ? Number(range[2]) : size - 1;
      if (!(start >= 0 && start < size && rawEnd >= start)) return c.body(null, 416, { "Content-Range": `bytes */${size}` });
      const end = Math.min(rawEnd, size - 1, start + SHOWN_RANGE_CHUNK - 1);
      const length = end - start + 1;
      return c.body(fileReadableStream(m.path, { start, end }), 206, {
        ...headers,
        "Content-Range": `bytes ${start}-${end}/${size}`,
        "Content-Length": String(length),
      });
    }
    if (size > SHOWN_MAX_WHOLE) throw new EtudeError("that file is too big to open here", 413);
    if (size === 0) return c.body(new Uint8Array(0), 200, { ...headers, "Content-Length": "0" });
    return c.body(fileReadableStream(m.path), 200, { ...headers, "Content-Length": String(size) });
  });
  // A message's fields as the app sends them.
  const sendInputOf = (b: any) => ({
    text: String(b.text ?? ""),
    attachments: Array.isArray(b.attachments) ? b.attachments.map(String) : [],
    model: b.model ?? undefined,
    effort: typeof b.effort === "string" ? b.effort : undefined,
    controls:
      b.controls && typeof b.controls === "object"
        ? (Object.fromEntries(Object.entries(b.controls).filter(([, v]) => typeof v === "string").slice(0, 8)) as Record<string, string>)
        : undefined,
    page: typeof b.page === "string" ? b.page : undefined,
    view: cleanView(b.view),
    replace: Number.isInteger(b.replace) && b.replace > 0 ? (b.replace as number) : undefined,
  });
  // Starts a turn and answers as soon as it has begun; the app follows it over /api/ws.
  const startTurn = async (id: string, sendInput: ReturnType<typeof sendInputOf>) => {
    let resolveStart!: (ev: Extract<AgentEvent, { type: "start" }>) => void;
    let rejectStart!: (err: unknown) => void;
    let settled = false;
    const started = new Promise<Extract<AgentEvent, { type: "start" }>>((res, rej) => {
      resolveStart = res;
      rejectStart = rej;
    });
    void agent
      .send(id, sendInput, (e) => {
        if (!settled && e.type === "start") {
          settled = true;
          resolveStart(e);
        }
      })
      .catch((err) => {
        if (!settled) {
          settled = true;
          rejectStart(err);
        } else {
          console.error("[agent] async turn failed after start:", err);
        }
      })
      .finally(() => {
        if (!settled) {
          settled = true;
          rejectStart(new AgentError("turn ended before starting", 500));
        }
      });
    const startEv = await started;
    return { turnId: startEv.turnId, conversation: startEv.conversation, userMessage: startEv.userMessage };
  };
  // /btw: a side chat beside this one, that knows it as it is now (even mid-reply), and its first question already going.
  app.post("/api/agent/conversations/:id/btw", async (c) => {
    agent.assertEnabled();
    const id = c.req.param("id");
    const b = await body(c);
    agent.conversationMeta(id);
    const text = String(b.text ?? "").trim();
    if (!text) throw new AgentError("write a question after /btw");
    const need = agent.consentNeeded(id, null);
    if (need) return c.json({ error: need.message, code: "ai_consent", provider: need.provider }, 409);
    const side = agent.openSideChat(id);
    try {
      return c.json(await startTurn(side.id, { ...sendInputOf(b), text, attachments: [], replace: undefined }));
    } catch (e) {
      await agent.deleteConversation(side.id).catch(() => {});
      throw e;
    }
  });
  app.post("/api/agent/conversations/:id/messages", async (c) => {
    agent.assertEnabled();
    const id = c.req.param("id");
    const b = await body(c);
    agent.conversationMeta(id);
    if (agent.runningTurn(id)) throw new AgentError("the agent is still working on this conversation", 409);
    // The iPhone app: a provider not agreed to yet gets nothing; the app asks and sends the same message again.
    const need = agent.consentNeeded(id, typeof b.model === "string" ? b.model : null);
    if (need) return c.json({ error: need.message, code: "ai_consent", provider: need.provider }, 409);
    const sendInput = sendInputOf(b);
    // Async mode (used with /api/ws): starts the turn and frees the HTTP/1.1 connection immediately after `start`.
    if (b.async === true || c.req.query("async") === "1") return c.json(await startTurn(id, sendInput));
    return streamSSE(c, async (sse) => {
      const queue: AgentEvent[] = [];
      let wake: (() => void) | null = null;
      let finished = false;
      const push = (e: AgentEvent) => {
        queue.push(e);
        wake?.();
      };
      const turn = agent
        .send(id, sendInput, push)
        .catch((e) => push({ type: "error", error: (e as Error).message }))
        .finally(() => {
          finished = true;
          wake?.();
        });
      // A closed tab doesn't stop the turn; the reply is saved and shows up when the panel reloads.
      sse.onAbort(() => {});
      while (!finished || queue.length) {
        if (!queue.length) await new Promise<void>((r) => (wake = r));
        wake = null;
        while (queue.length) {
          const e = queue.shift()!;
          await sse.writeSSE({ event: e.type, data: JSON.stringify(e) }).catch(() => {});
        }
      }
      await turn;
    });
  });
  app.post("/api/agent/turns/:turn/confirm", async (c) => {
    const b = await body(c);
    if (typeof b.allow !== "boolean" || (b.optionId !== undefined && typeof b.optionId !== "string")) throw new AgentError("give a boolean allow and an optional optionId string");
    if (!agent.confirm(c.req.param("turn"), String(b.callId ?? ""), b.allow, b.optionId)) throw new AgentError("nothing is waiting for that confirmation", 404);
    return c.json({ ok: true });
  });
  // The app's answer when the model asked to see the screen (read_screen, screenshot).
  app.post("/api/agent/turns/:turn/look", async (c) => {
    const b = await body(c);
    const r = { text: typeof b.text === "string" ? b.text : undefined, image: typeof b.image === "string" ? b.image : undefined, width: Number(b.width) || undefined, height: Number(b.height) || undefined, error: typeof b.error === "string" ? b.error.slice(0, 300) : undefined };
    if (!agent.look(c.req.param("turn"), String(b.callId ?? ""), r)) throw new AgentError("nothing is waiting for that look", 404);
    return c.json({ ok: true });
  });
  app.post("/api/agent/turns/:turn/stop", (c) => c.json({ stopped: agent.stop(c.req.param("turn")) }));
  // A turn that's still going, from another connection (the window reloaded): what it did so far, then the rest live.
  app.get("/api/agent/turns/:turn/events", (c) => {
    const id = c.req.param("turn");
    const queue: { e: AgentEvent; replay: boolean }[] = [];
    let wake: (() => void) | null = null;
    let ended = false;
    const stopFollowing = agent.follow(
      id,
      (e, replay) => {
        queue.push({ e, replay });
        wake?.();
      },
      () => {
        ended = true;
        wake?.();
      },
    );
    if (!stopFollowing) throw new AgentError("that turn is over", 404);
    return streamSSE(c, async (sse) => {
      let gone = false;
      sse.onAbort(() => {
        gone = true;
        wake?.();
      });
      let idle = 0;
      try {
        for (;;) {
          while (queue.length) {
            const { e, replay } = queue.shift()!;
            await sse.writeSSE({ event: e.type, data: JSON.stringify(replay ? { ...e, replay } : e) });
            if (e.type === "done") return;
          }
          if (gone || ended) return;
          // A ping every 15 s; a turn that died without `done` ends the stream on the second quiet one.
          const woke = await new Promise<boolean>((r) => {
            const t = setTimeout(() => r(false), 15_000);
            t.unref?.();
            wake = () => (clearTimeout(t), r(true));
          });
          wake = null;
          if (woke) idle = 0;
          else {
            await sse.write(": ping\n\n");
            if (!agent.turnOpen(id) && ++idle >= 2) return;
          }
        }
      } catch {
        // The window went away.
      } finally {
        stopFollowing();
      }
    });
  });
  // Steer: words for the reply being written; the model reads them after the step it's on.
  app.post("/api/agent/turns/:turn/steer", async (c) => {
    const b = await body(c);
    return c.json({ steered: await agent.steer(c.req.param("turn"), String(b.text ?? ""), Array.isArray(b.attachments) ? b.attachments.map(String) : []) });
  });
  // How much Ask asks before acting: ask (every change), dangerous (only what could do harm), allow (never).
  app.get("/api/agent/permission", (c) => c.json({ permission: agent.permission() }));
  app.put("/api/agent/permission", async (c) => c.json({ permission: agent.setPermission(String((await body(c)).permission ?? "")) }));
  app.post("/api/agent/conversations/:id/undo", async (c) => {
    const b = await body(c);
    const id = typeof b.messageId === "string" && /^\d+$/.test(b.messageId) ? Number(b.messageId) : b.messageId;
    return c.json(agent.undo(c.req.param("id"), id));
  });

  const remoteConsentNeeded = (url: string, what: "audio" | "text") => {
    if (!etude.requireAiConsent) return null;
    const provider = aiProviderId({ kind: "openai-chat", url });
    const consent = etude.settings().aiConsent;
    if (!provider || (Object.hasOwn(consent, provider) && consent[provider])) return null;
    const name = aiProviderName(provider);
    return {
      provider,
      message: `Etude needs your OK before it sends your ${what} to ${name}. Agree when the app asks, or in Settings → AI grading.`,
    };
  };

  // Speech-to-text dictation via local offline engines (when installed, e.g. voxtype) or OpenRouter (/api/v1/audio/transcriptions).
  let voxtypeChecked: boolean | null = null;
  const hasVoxtype = () => {
    if (voxtypeChecked === null) {
      try {
        const r = spawnSync("voxtype", ["--version"], { stdio: "ignore", timeout: 2000 });
        voxtypeChecked = !r.error && r.status === 0;
      } catch {
        voxtypeChecked = false;
      }
    }
    return voxtypeChecked;
  };
  const runVoxtype = (filePath: string) =>
    new Promise<string>((resolve, reject) => {
      const child = spawn("voxtype", ["transcribe", filePath], { stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      let err = "";
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error("timed out after 45s"));
      }, 45_000);
      child.stdout?.on("data", (d: Buffer) => {
        if (out.length < 4 * 1024 * 1024) out += d.toString("utf8");
      });
      child.stderr?.on("data", (d: Buffer) => {
        if (err.length < 64 * 1024) err += d.toString("utf8");
      });
      child.on("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve(out);
        else reject(new Error(err.trim() || `voxtype exited with code ${code}`));
      });
    });
  const parseVoxtypeStdout = (stdout: string) => {
    const lines = stdout.replace(/\r/g, "").split("\n");
    const procIdx = lines.findIndex((l) => /^Processing \d+ samples\b/.test(l.trim()));
    const rest = procIdx >= 0 ? lines.slice(procIdx + 1) : lines.filter((l) => !/^(Loading audio file:|Audio format:|Processing )/.test(l.trim()));
    return rest.join("\n").trim();
  };

  const DIRECT_STT_MODELS = [
    { id: "direct:groq/whisper-large-v3-turbo", name: "Groq: Whisper Large v3 Turbo" },
    { id: "direct:groq/whisper-large-v3", name: "Groq: Whisper Large v3" },
    { id: "direct:openai/gpt-4o-mini-transcribe", name: "OpenAI: GPT-4o Mini Transcribe" },
    { id: "direct:openai/gpt-4o-transcribe", name: "OpenAI: GPT-4o Transcribe" },
    { id: "direct:openai/whisper-1", name: "OpenAI: Whisper 1" },
    { id: "direct:gemini/gemini-2.5-flash", name: "Google: Gemini 2.5 Flash" },
    { id: "direct:gemini/gemini-2.5-flash-lite", name: "Google: Gemini 2.5 Flash-Lite" },
  ];

  const FALLBACK_STT_MODELS = [
    { id: "elevenlabs/scribe-v2", name: "ElevenLabs: Scribe v2" },
    { id: "google/gemini-3.5-transcribe", name: "Google: Gemini 3.5 Transcribe" },
    { id: "mistralai/voxtral-small-transcribe-3-0", name: "Mistral: Voxtral Small Transcribe 3" },
    { id: "mistralai/voxtral-mini-transcribe-3-0", name: "Mistral: Voxtral Mini Transcribe 3" },
    { id: "x-ai/grok-stt-2.0", name: "Grok STT 2.0" },
    { id: "openai/gpt-4o-transcribe", name: "OpenAI: GPT-4o Transcribe" },
    { id: "openai/gpt-4o-mini-transcribe", name: "OpenAI: GPT-4o Mini Transcribe" },
    { id: "openai/whisper-large-v3", name: "OpenAI: Whisper Large v3" },
    { id: "assemblyai/universal-3-6-pro", name: "AssemblyAI: Universal-3.6 Pro" },
  ];
  let sttCache: { at: number; models: { id: string; name: string }[] } | null = null;

  app.get("/api/agent/stt/models", async (c) => {
    agent.assertEnabled();
    const keys = {
      openrouter: !!process.env.OPENROUTER_API_KEY?.trim(),
      openai: !!process.env.OPENAI_API_KEY?.trim(),
      groq: !!process.env.GROQ_API_KEY?.trim(),
      gemini: !!process.env.GEMINI_API_KEY?.trim(),
    };
    const hasKey = keys.openrouter;
    const now = Date.now();
    if (!sttCache || now - sttCache.at > 10 * 60 * 1000) {
      try {
        const res = await fetch("https://openrouter.ai/api/v1/audio/transcriptions/models", {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const json = (await res.json()) as { data?: { id?: string; name?: string }[] } | { id?: string; name?: string }[];
          const raw = Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : [];
          const list = raw
            .filter((m): m is { id: string; name?: string } => typeof m?.id === "string" && m.id.length > 0)
            .map((m) => ({ id: m.id, name: typeof m.name === "string" && m.name.trim() ? m.name.trim() : m.id }));
          if (list.length) sttCache = { at: now, models: list };
        }
      } catch {
        // Offline or timeout: fall back cleanly below.
      }
    }
    const localModels = [
      ...(hasVoxtype() ? [{ id: "local/voxtype", name: "Local: Voxtype (offline)" }] : []),
      { id: "local/custom", name: "Local: OpenAI-compatible server" },
    ];
    return c.json({ hasKey, keys, models: [...localModels, ...DIRECT_STT_MODELS, ...(sttCache?.models ?? FALLBACK_STT_MODELS)] });
  });

  app.post("/api/agent/stt/transcribe", async (c) => {
    agent.assertEnabled();
    const b = await body<{ data?: unknown; format?: unknown; model?: unknown; localUrl?: unknown; localModel?: unknown }>(c);
    const data = typeof b.data === "string" ? b.data.trim() : "";
    const model = typeof b.model === "string" && b.model.trim() ? b.model.trim() : "elevenlabs/scribe-v2";
    const fmtRaw = typeof b.format === "string" ? b.format.toLowerCase().trim() : "wav";
    const allowedFormats = new Set(["wav", "mp3", "m4a", "webm", "ogg", "aac", "flac"]);
    const format = allowedFormats.has(fmtRaw) ? fmtRaw : "wav";
    if (!data) throw new EtudeError("audio data is required", 400);
    if (data.length > 24 * 1024 * 1024) throw new EtudeError("audio clip is too large (max ~18 MB)", 413);

    const transcribeLocalVoxtype = async () => {
      const tmp = join(tmpdir(), `etude-stt-${randomBytes(8).toString("hex")}.${format}`);
      try {
        writeFileSync(tmp, Buffer.from(data, "base64"));
        const stdout = await runVoxtype(tmp);
        return parseVoxtypeStdout(stdout);
      } finally {
        try {
          unlinkSync(tmp);
        } catch {}
      }
    };

    const transcribeMultipart = async (url: string, modelName: string, apiKey?: string) => {
      const bytes = Buffer.from(data, "base64");
      const form = new FormData();
      form.append("file", new Blob([bytes], { type: `audio/${format}` }), `audio.${format}`);
      if (modelName) form.append("model", modelName);
      const headers: Record<string, string> = {};
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      const res = await fetch(url, { method: "POST", headers, body: form, signal: AbortSignal.timeout(60_000) });
      const rawText = await res.text();
      let parsed: { text?: string; error?: { message?: string } | string } | null = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }
      if (!res.ok) {
        const msg =
          typeof parsed?.error === "string"
            ? parsed.error
            : parsed?.error?.message || rawText.slice(0, 200) || `Transcription error (${res.status})`;
        return { ok: false as const, status: res.status, error: msg };
      }
      return { ok: true as const, text: typeof parsed?.text === "string" ? parsed.text.trim() : rawText.trim() };
    };

    if (model === "local/voxtype") {
      if (!hasVoxtype()) return c.json({ error: "Local voxtype is not installed on this server." }, 400);
      try {
        return c.json({ text: await transcribeLocalVoxtype() });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return c.json({ error: `Local transcription failed: ${msg.slice(0, 200)}` }, 500);
      }
    }

    if (model === "local/custom") {
      const rawUrl = typeof b.localUrl === "string" ? b.localUrl.trim() : "";
      const localModel = typeof b.localModel === "string" ? b.localModel.trim() : "whisper-1";
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(rawUrl || "http://127.0.0.1:8000/v1/audio/transcriptions");
      } catch {
        return c.json({ error: "Invalid local server URL." }, 400);
      }
      const host = parsedUrl.hostname.replace(/^\[|\]$/g, "").toLowerCase();
      if (parsedUrl.protocol !== "http:" || !["127.0.0.1", "localhost", "::1"].includes(host)) {
        return c.json({ error: "Local server URL must be http://127.0.0.1 or http://localhost." }, 400);
      }
      const customConsent = remoteConsentNeeded(parsedUrl.toString(), "audio");
      if (customConsent) return c.json({ error: customConsent.message, code: "ai_consent", provider: customConsent.provider }, 409);
      try {
        const r = await transcribeMultipart(parsedUrl.toString(), localModel);
        if (!r.ok) return c.json({ error: r.error }, r.status >= 400 && r.status < 600 ? (r.status as 400) : 502);
        return c.json({ text: r.text });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return c.json({ error: `Couldn't reach local server at ${parsedUrl.origin}: ${msg.slice(0, 160)}` }, 502);
      }
    }

    if (model.startsWith("direct:groq/")) {
      const url = "https://api.groq.com/openai/v1/audio/transcriptions";
      const need = remoteConsentNeeded(url, "audio");
      if (need) return c.json({ error: need.message, code: "ai_consent", provider: need.provider }, 409);
      const apiKey = process.env.GROQ_API_KEY?.trim();
      if (!apiKey) return c.json({ error: "Groq API key (GROQ_API_KEY) is not configured.", needsKey: true }, 400);
      const r = await transcribeMultipart(url, model.slice("direct:groq/".length), apiKey);
      if (!r.ok) return c.json({ error: r.error }, r.status >= 400 && r.status < 600 ? (r.status as 400) : 502);
      return c.json({ text: r.text });
    }

    if (model.startsWith("direct:openai/")) {
      const url = "https://api.openai.com/v1/audio/transcriptions";
      const need = remoteConsentNeeded(url, "audio");
      if (need) return c.json({ error: need.message, code: "ai_consent", provider: need.provider }, 409);
      const apiKey = process.env.OPENAI_API_KEY?.trim();
      if (!apiKey) return c.json({ error: "OpenAI API key (OPENAI_API_KEY) is not configured.", needsKey: true }, 400);
      const r = await transcribeMultipart(url, model.slice("direct:openai/".length), apiKey);
      if (!r.ok) return c.json({ error: r.error }, r.status >= 400 && r.status < 600 ? (r.status as 400) : 502);
      return c.json({ text: r.text });
    }

    if (model.startsWith("direct:gemini/")) {
      const gModel = encodeURIComponent(model.slice("direct:gemini/".length));
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${gModel}:generateContent`;
      const need = remoteConsentNeeded(url, "audio");
      if (need) return c.json({ error: need.message, code: "ai_consent", provider: need.provider }, 409);
      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) return c.json({ error: "Gemini API key (GEMINI_API_KEY) is not configured.", needsKey: true }, 400);
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: "Transcribe this audio verbatim. Return only the spoken words with punctuation and nothing else." },
                { inline_data: { mime_type: `audio/${format}`, data } },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(60_000),
      });
      const rawText = await res.text();
      let parsed: { candidates?: { content?: { parts?: { text?: string }[] } }[]; error?: { message?: string } } | null = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }
      if (!res.ok) {
        return c.json({ error: parsed?.error?.message || rawText.slice(0, 200) || `Gemini error (${res.status})` }, res.status >= 400 && res.status < 600 ? (res.status as 400) : 502);
      }
      const text = (parsed?.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
      return c.json({ text });
    }

    const openRouterUrl = "https://openrouter.ai/api/v1/audio/transcriptions";
    const need = remoteConsentNeeded(openRouterUrl, "audio");
    if (need) return c.json({ error: need.message, code: "ai_consent", provider: need.provider }, 409);
    const key = process.env.OPENROUTER_API_KEY?.trim();
    if (!key) {
      if (hasVoxtype()) {
        try {
          return c.json({ text: await transcribeLocalVoxtype(), model: "local/voxtype" });
        } catch {}
      }
      return c.json({ error: "OpenRouter API key is not configured.", needsKey: true }, 400);
    }

    const res = await fetch(openRouterUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://etude.study",
        "X-Title": "Etude",
      },
      body: JSON.stringify({
        model,
        input_audio: { data, format },
      }),
      signal: AbortSignal.timeout(60_000),
    });

    const rawText = await res.text();
    let parsed: { text?: string; error?: { message?: string } | string } | null = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      if (res.status === 402 && hasVoxtype()) {
        try {
          return c.json({ text: await transcribeLocalVoxtype(), model: "local/voxtype" });
        } catch {}
      }
      const msg =
        typeof parsed?.error === "string"
          ? parsed.error
          : parsed?.error?.message || rawText.slice(0, 200) || `OpenRouter error (${res.status})`;
      return c.json({ error: msg }, res.status >= 400 && res.status < 600 ? (res.status as 400) : 502);
    }
    return c.json({ text: typeof parsed?.text === "string" ? parsed.text.trim() : "" });
  });

  // Text-to-speech ("Read aloud") via OpenRouter (/api/v1/audio/speech).
  const FALLBACK_TTS_MODELS: { id: string; name: string; voices: string[] }[] = [
    { id: "elevenlabs/eleven-v4-turbo", name: "ElevenLabs: Eleven v4 Turbo", voices: ["george", "sarah", "adam", "alice", "bella", "charlie", "liam", "lily"] },
    { id: "elevenlabs/eleven-v4", name: "ElevenLabs: Eleven v4", voices: ["george", "sarah", "adam", "alice", "bella", "charlie", "liam", "lily"] },
    { id: "google/gemini-3.8-flash-tts", name: "Google: Gemini 3.8 Flash TTS", voices: ["Zephyr", "Puck", "Charon", "Kore", "Fenrir", "Aoede"] },
    { id: "x-ai/grok-voice-tts-1.0", name: "Grok Voice TTS 1.0", voices: ["eve", "ara", "rex", "sal", "leo"] },
    { id: "minimax/speech-2.8-turbo", name: "MiniMax: Speech 2.8 Turbo", voices: ["English_expressive_narrator", "English_radiant_girl", "English_magnetic_voiced_man"] },
    { id: "mistralai/voxtral-mini-tts-3-0", name: "Mistral: Voxtral TTS 3", voices: ["en_paul_neutral", "en_paul_happy"] },
    { id: "hexgrad/kokoro-82m", name: "Kokoro 82M", voices: ["af_heart", "af_bella", "af_alloy", "am_adam"] },
  ];
  let ttsCache: { at: number; models: { id: string; name: string; voices: string[] }[] } | null = null;

  app.get("/api/agent/tts/models", async (c) => {
    agent.assertEnabled();
    const hasKey = !!process.env.OPENROUTER_API_KEY?.trim();
    const now = Date.now();
    if (!ttsCache || now - ttsCache.at > 10 * 60 * 1000) {
      try {
        const res = await fetch("https://openrouter.ai/api/v1/audio/speech/models", {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const json = (await res.json()) as {
            data?: {
              id?: string;
              name?: string;
              output_modalities?: { supported_parameters?: { voice?: { values?: unknown[] } } }[];
            }[];
          };
          const raw = Array.isArray(json?.data) ? json.data : [];
          const list = raw
            .filter((m): m is NonNullable<typeof m> & { id: string } => typeof m?.id === "string" && m.id.length > 0)
            .map((m) => {
              const voices: string[] = [];
              for (const om of m.output_modalities ?? []) {
                const vals = om?.supported_parameters?.voice?.values;
                if (Array.isArray(vals)) {
                  for (const v of vals) if (typeof v === "string" && v && voices.length < 40) voices.push(v);
                }
              }
              return {
                id: m.id,
                name: typeof m.name === "string" && m.name.trim() ? m.name.trim() : m.id,
                voices,
              };
            });
          if (list.length) ttsCache = { at: now, models: list };
        }
      } catch {
        // Offline or timeout: fall back cleanly below.
      }
    }
    return c.json({ hasKey, models: ttsCache?.models ?? FALLBACK_TTS_MODELS });
  });

  app.post("/api/agent/tts/speak", async (c) => {
    agent.assertEnabled();
    const b = await body<{ text?: unknown; model?: unknown; voice?: unknown }>(c);
    const rawInput = typeof b.text === "string" ? b.text.trim() : "";
    if (!rawInput) throw new EtudeError("text is required", 400);
    const url = "https://openrouter.ai/api/v1/audio/speech";
    const need = remoteConsentNeeded(url, "text");
    if (need) return c.json({ error: need.message, code: "ai_consent", provider: need.provider }, 409);
    const key = process.env.OPENROUTER_API_KEY?.trim();
    if (!key) {
      return c.json({ error: "OpenRouter API key is not configured.", needsKey: true }, 400);
    }
    const input = rawInput.slice(0, 12_000);
    const model = typeof b.model === "string" && b.model.trim() ? b.model.trim() : "elevenlabs/eleven-v4-turbo";
    const voice = typeof b.voice === "string" && b.voice.trim() ? b.voice.trim() : undefined;

    const payload: Record<string, unknown> = {
      model,
      input,
      response_format: "mp3",
    };
    if (voice) payload.voice = voice;

    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://etude.study",
        "X-Title": "Etude",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(60_000),
    });

    if (!res.ok) {
      const rawText = await res.text();
      let parsed: { error?: { message?: string } | string } | null = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }
      const msg =
        typeof parsed?.error === "string"
          ? parsed.error
          : parsed?.error?.message || rawText.slice(0, 200) || `OpenRouter TTS error (${res.status})`;
      return c.json({ error: msg }, res.status >= 400 && res.status < 600 ? (res.status as 400) : 502);
    }

    const buf = await res.arrayBuffer();
    const ct = res.headers.get("content-type") || "audio/mpeg";
    return new Response(buf, {
      status: 200,
      headers: {
        "Content-Type": ct,
        "Cache-Control": "no-store",
      },
    });
  });
}
