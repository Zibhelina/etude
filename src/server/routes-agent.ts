// Agent routes: models, conversations, profiles, harnesses, controls, attachments, shown files, SSE turns, and permissions.
import type { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { statSync } from "node:fs";
import { EtudeError, type Etude } from "../core/engine.ts";
import { HARNESS_PRESETS, type AgentProfile, type HarnessPresetId } from "../core/agent-profiles.ts";
import { agentFor, AgentError, AGENT_MAX_ATTACHMENT_BYTES, cleanView, type AgentEvent } from "../core/agent.ts";
import type { AgentEffort } from "../core/ai.ts";
import { probeLocalProgress } from "../core/local-progress.ts";
import { speechRoutes } from "./routes-speech.ts";
import { registerAgentHubRoutes } from "./routes-agent-hub.ts";
import { body, readBody } from "./http.ts";
import { fileReadableStream, sendFile, type AppOptions } from "./route-ctx.ts";

/** What HEAD gets from an event stream. Hono runs the GET handler for it and drops the body, which would leave the stream running. */
const SSE_HEAD_HEADERS = { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" };

/** Per-range and whole-file caps for agent-shown files, matching `folders.ts`. */
const SHOWN_RANGE_CHUNK = 8 * 1024 * 1024;
const SHOWN_MAX_WHOLE = 256 * 1024 * 1024;

export function agentRoutes(app: Hono, etude: Etude, opts?: AppOptions) {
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
    const b = await body<Record<string, unknown> & { model?: string | null }>(c);
    return c.json(agent.createConversation(b.model ?? null, typeof b.profile === "string" ? b.profile : null, typeof b.cwd === "string" ? b.cwd : null));
  });
  app.post("/api/agent/cwd/check", async (c) => {
    const b = await body(c);
    return c.json({ path: agent.checkCwd(typeof b.path === "string" ? b.path : "") });
  });
  // Agent profiles (who you talk to). The server is the user's own app; the assistant goes through the CLI guard.
  app.get("/api/agent/profiles", async (c) => c.json(agent.profiles()));
  app.post("/api/agent/profiles", async (c) => {
    const b = await body<Partial<AgentProfile> & { duplicate?: unknown; makeDefault?: unknown }>(c);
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
    const existing = ids.filter((id) => agent.hasConversation(id));
    const batch = agent.backgroundTasksBatch(existing);
    const tasks: Record<string, ReturnType<typeof agent.backgroundTasks>> = {};
    for (const id of existing) tasks[id] = batch.get(id) ?? [];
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
    if (c.req.method === "HEAD") return c.body(null, 200, SSE_HEAD_HEADERS);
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
  app.post("/api/agent/controls/refresh", async (c) => c.json(await agent.refreshControls(c.req.query("conv") || null, c.req.query("profile") || null, c.req.query("harness") || null)));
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
    let size: number;
    try {
      size = statSync(m.path).size;
    } catch {
      throw new AgentError("that file isn't there anymore", 404);
    }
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
  const sendInputOf = (b: Record<string, unknown>) => ({
    text: String(b.text ?? ""),
    attachments: Array.isArray(b.attachments) ? b.attachments.map(String) : [],
    model: (b.model as string | null | undefined) ?? undefined,
    effort: typeof b.effort === "string" ? (b.effort as AgentEffort) : undefined,
    controls:
      b.controls && typeof b.controls === "object"
        ? (Object.fromEntries(Object.entries(b.controls).filter(([, v]) => typeof v === "string").slice(0, 8)) as Record<string, string>)
        : undefined,
    page: typeof b.page === "string" ? b.page : undefined,
    view: cleanView(b.view),
    replace: Number.isInteger(b.replace) && (b.replace as number) > 0 ? (b.replace as number) : undefined,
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
  app.post("/api/agent/turns/:turn/answer", async (c) => {
    const b = await body(c);
    if (!agent.answerQuestion(c.req.param("turn"), String(b.callId ?? ""), { action: b.action, content: b.content })) {
      throw new AgentError("nothing is waiting for that question", 404);
    }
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
    if (c.req.method === "HEAD") {
      if (!agent.turnOpen(id)) throw new AgentError("that turn is over", 404);
      return c.body(null, 200, SSE_HEAD_HEADERS);
    }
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
    const b = await body<{ messageId?: number | string }>(c);
    const id = typeof b.messageId === "string" && /^\d+$/.test(b.messageId) ? Number(b.messageId) : (b.messageId as number | undefined);
    return c.json(agent.undo(c.req.param("id"), id));
  });
  speechRoutes(app, etude);
  registerAgentHubRoutes(app, agent, { appOptions: opts });

  app.post("/api/agent/lecture", async (c) => {
    agent.assertEnabled();
    const b = await body<{ transcript?: unknown; summary?: boolean; visuals?: boolean }>(c);
    return c.json(await agent.lecture(typeof b.transcript === "string" ? b.transcript : "", {
      summary: b.summary === true, visuals: b.visuals === true,
    }, c.req.raw.signal));
  });
}
