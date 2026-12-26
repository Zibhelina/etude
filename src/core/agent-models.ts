import { ANTHROPIC_VERSION, DEFAULT_ETUDE_AI_CHAT_MODEL, type ChatProvider } from "./ai.ts";
import {
  DIRECT_PROVIDERS,
  directProviderById,
  directProviderForUrl,
  isLocalUrl,
  modelsUrlForChatUrl,
  normalizeChatCompletionsUrl,
  type DirectProviderSpec,
} from "./ai-providers.ts";
import { accountFor } from "./account.ts";
import { chatGptStatus, listChatGptModels } from "./chatgpt.ts";
import type { Etude } from "./engine.ts";
import { AgentError, type ModelGroup } from "./agent-types.ts";

const OPENROUTER_CHAT = "https://openrouter.ai/api/v1/chat/completions";

interface ModelHost {
  etude: Etude;
  openRouterModelsUrl: string;
  configured(): boolean;
  defaultChatModel(): string | null;
  assertEnabled(): void;
}

export class AgentModels {
  private readonly host: ModelHost;
  private readonly etude: Etude;
  private modelCache: { at: number; groups: ModelGroup[] } | null = null;

  constructor(host: ModelHost) {
    this.host = host;
    this.etude = host.etude;
  }

  clearModelCache() {
    this.modelCache = null;
  }

  /** A model ref as a provider. Refs: `etude:<id>`, `chatgpt:<slug>`, `anthropic:<id>`, `openai:<id>`, `gemini:<id>`, `groq:<id>`, `deepseek:<id>`, `xai:<id>`, `trustedrouter:<id>`, `openrouter:<id>`, `local:<id>`, `custom:<id>`; null means the feedback provider. */
  resolveModel(ref: string | null | undefined): ChatProvider {
    this.host.assertEnabled();
    const ai = this.etude.settings().ai;
    const fb = ai.feedback;
    const r = ref ?? ai.agent?.model ?? null;
    if (!r) {
      if (!fb) throw new AgentError("no AI provider is set up; choose one in Settings → AI grading", 409);
      return fb;
    }
    const i = r.indexOf(":");
    const kind = i < 0 ? "" : r.slice(0, i);
    const model = r.slice(i + 1);
    if (kind === "etude") return { kind: "etude-cloud", model, vision: this.visionOf(r), ...(fb?.kind === "etude-cloud" && fb.server ? { server: fb.server } : {}), timeoutMs: 180_000 };
    if (kind === "chatgpt") return { kind: "chatgpt", model, vision: true, ...(fb?.kind === "chatgpt" && fb.baseUrl ? { baseUrl: fb.baseUrl } : {}), timeoutMs: 180_000 };
    if (kind === "openrouter") {
      const env = fb?.kind === "openai-chat" && /openrouter\.ai/.test(fb.url) ? fb.apiKeyEnv : "OPENROUTER_API_KEY";
      const url = fb?.kind === "openai-chat" && /openrouter/.test(fb.url) ? fb.url : OPENROUTER_CHAT;
      return { kind: "openai-chat", url, model, apiKeyEnv: env ?? "OPENROUTER_API_KEY", vision: this.visionOf(r), timeoutMs: 180_000 };
    }
    const direct = directProviderById(kind);
    if (direct) {
      if (direct.kind === "anthropic") {
        const matchFb = fb?.kind === "anthropic" ? fb : null;
        return {
          kind: "anthropic",
          ...(matchFb?.url ? { url: matchFb.url } : { url: direct.url }),
          model,
          apiKeyEnv: matchFb?.apiKeyEnv !== undefined ? matchFb.apiKeyEnv : direct.apiKeyEnv,
          vision: this.visionOf(r),
          timeoutMs: Math.max(matchFb?.timeoutMs ?? 0, 180_000),
        };
      }
      const matchFb = fb?.kind === "openai-chat" && directProviderForUrl(fb.url)?.id === direct.id ? fb : null;
      return {
        kind: "openai-chat",
        url: matchFb?.url ?? direct.url,
        model,
        apiKeyEnv: matchFb?.apiKeyEnv ?? direct.apiKeyEnv,
        vision: this.visionOf(r),
        timeoutMs: Math.max(matchFb?.timeoutMs ?? 0, 180_000),
      };
    }
    if (kind === "local") {
      const localUrl = ai.localUrl?.trim()
        ? normalizeChatCompletionsUrl(ai.localUrl)
        : fb?.kind === "openai-chat" && isLocalUrl(fb.url)
          ? fb.url
          : "";
      if (!localUrl) throw new AgentError("no local model server is configured; set one in Settings → AI", 409);
      const matchFb = fb?.kind === "openai-chat" && isLocalUrl(fb.url) ? fb : null;
      return {
        kind: "openai-chat",
        url: localUrl,
        model,
        ...(matchFb?.apiKeyEnv ? { apiKeyEnv: matchFb.apiKeyEnv } : {}),
        vision: this.visionOf(r),
        timeoutMs: Math.max(matchFb?.timeoutMs ?? 0, 180_000),
      };
    }
    if (kind === "custom") {
      if (fb?.kind !== "openai-chat" && fb?.kind !== "anthropic") throw new AgentError("no custom endpoint is configured", 409);
      return { ...fb, model, timeoutMs: Math.max(fb.timeoutMs ?? 0, 180_000) };
    }
    if (kind === "agent") throw new AgentError(`"${r}" is an external agent, not a chat model`, 409);
    throw new AgentError(`unknown model "${r}" (use etude:<model>, chatgpt:<model>, anthropic:<model>, openai:<model>, gemini:<model>, groq:<model>, deepseek:<model>, xai:<model>, trustedrouter:<model>, openrouter:<model>, local:<model>, custom:<model> or agent:<id>)`);
  }

  private visionOf(ref: string): boolean {
    for (const g of this.modelCache?.groups ?? []) for (const m of g.models) if (m.ref === ref) return !!m.vision;
    return true;
  }

  /** The ref of the feedback provider, for display. */
  feedbackRef(): string | null {
    const fb = this.etude.settings().ai.feedback;
    if (!fb) return null;
    if (fb.kind === "etude-cloud") return `etude:${fb.model || DEFAULT_ETUDE_AI_CHAT_MODEL}`;
    if (fb.kind === "chatgpt") return `chatgpt:${fb.model}`;
    if (fb.kind === "anthropic") return !fb.url || directProviderForUrl(fb.url)?.id === "anthropic" ? `anthropic:${fb.model}` : `custom:${fb.model}`;
    if (/openrouter\.ai/.test(fb.url)) return `openrouter:${fb.model}`;
    const direct = directProviderForUrl(fb.url);
    if (direct) return `${direct.id}:${fb.model}`;
    if (isLocalUrl(fb.url)) return `local:${fb.model}`;
    return `custom:${fb.model}`;
  }

  /** Lists live models from a direct API provider, falling back to curated defaults if listing fails. */
  private async listDirectModels(spec: DirectProviderSpec, apiKey: string, extraModel?: string): Promise<ModelGroup> {
    const g: ModelGroup = { provider: spec.id, label: spec.label, models: [] };
    try {
      const headers: Record<string, string> =
        spec.kind === "anthropic"
          ? { "x-api-key": apiKey, "anthropic-version": ANTHROPIC_VERSION }
          : { Authorization: `Bearer ${apiKey}` };
      const res = await fetch(spec.modelsUrl, { headers, signal: AbortSignal.timeout(8_000) });
      if (res.ok) {
        const body = (await res.json()) as { data?: { id?: unknown; name?: unknown; display_name?: unknown; supported_parameters?: unknown; architecture?: { input_modalities?: unknown } }[] };
        const raw = Array.isArray(body?.data) ? body.data : [];
        const skipRe =
          spec.id === "openai"
            ? /(embedding|whisper|tts|dall-e|moderation|realtime|transcribe|sora|babbage|davinci|audio-preview|image-|computer-use)/i
            : spec.id === "gemini"
              ? /(embedding|imagen|veo|aqa|lyria|tts|transcribe|learnlm)/i
              : spec.id === "groq"
                ? /(whisper|playai|tts|guard|orpheus|distil-whisper)/i
                : spec.id === "xai"
                  ? /(image|video|embed)/i
                  : /(embedding|whisper|tts|dall-e)/i;
        const seen = new Set<string>();
        const parsed: { ref: string; name: string; vision: boolean }[] = [];
        for (const m of raw) {
          let id = String(m?.id ?? "").trim();
          if (!id) continue;
          if (spec.id === "gemini" && id.startsWith("models/")) id = id.slice("models/".length);
          if (skipRe.test(id) || seen.has(id)) continue;
          seen.add(id);
          if (spec.id === "trustedrouter") {
            // Its list says what each model takes, so keep the ones that can call tools, as for OpenRouter.
            if (!Array.isArray(m.supported_parameters) || !m.supported_parameters.includes("tools")) continue;
            const inputs = m.architecture?.input_modalities;
            parsed.push({ ref: `trustedrouter:${id}`, name: typeof m.name === "string" && m.name ? m.name : id, vision: Array.isArray(inputs) && inputs.includes("image") });
            continue;
          }
          const name = typeof m?.display_name === "string" && m.display_name.trim() ? m.display_name.trim() : id;
          const vision = spec.id === "anthropic" || spec.id === "gemini" || spec.id === "openai" || /vision|vl|4o|gpt-5|gpt-6|scout|maverick|grok-2-vision|grok-3/i.test(id);
          parsed.push({ ref: `${spec.id}:${id}`, name, vision });
        }
        if (parsed.length) g.models = parsed;
      }
    } catch {
      // Fall back to the curated list below.
    }
    if (!g.models.length) {
      g.models = spec.fallbackModels.map((m) => ({ ref: `${spec.id}:${m.id}`, name: m.name, vision: m.vision !== false }));
    }
    if (extraModel?.trim() && !g.models.some((m) => m.ref === `${spec.id}:${extraModel.trim()}`)) {
      g.models.unshift({ ref: `${spec.id}:${extraModel.trim()}`, name: extraModel.trim(), vision: true });
    }
    return g;
  }

  /** Lists models served by a configured local OpenAI-compatible server (Ollama, LM Studio, llama.cpp, vLLM). */
  private async listLocalModels(localUrl: string, extraModel?: string, extraVision?: boolean, apiKeyEnv?: string): Promise<ModelGroup> {
    let hostLabel = localUrl;
    try {
      const u = new URL(localUrl);
      if (u.port === "11434") hostLabel = "Local (Ollama)";
      else if (u.port === "1234") hostLabel = "Local (LM Studio)";
      else hostLabel = `Local (${u.host})`;
    } catch {
      // Keep the configured URL as the label.
    }
    const g: ModelGroup = { provider: "local", label: hostLabel, models: [] };
    try {
      const k = apiKeyEnv ? process.env[apiKeyEnv] : undefined;
      const res = await fetch(modelsUrlForChatUrl(localUrl), {
        headers: k ? { Authorization: `Bearer ${k}` } : undefined,
        signal: AbortSignal.timeout(1_500),
      });
      if (res.ok) {
        const body = (await res.json()) as { data?: { id?: unknown; name?: unknown }[]; models?: { id?: unknown; name?: unknown }[] };
        const rows = Array.isArray(body?.data) ? body.data : Array.isArray(body?.models) ? body.models : [];
        const seen = new Set<string>();
        for (const row of rows) {
          const id = String(row?.id ?? row?.name ?? "").trim();
          if (!id || seen.has(id)) continue;
          seen.add(id);
          g.models.push({ ref: `local:${id}`, name: id, vision: /vl|vision|llava|gemma3|qwen2\.5-vl|qwen3-vl|pixtral|minicpm-v/i.test(id) });
        }
      }
    } catch {
      if (!extraModel?.trim()) g.error = `couldn't reach local server at ${localUrl}`;
    }
    if (extraModel?.trim() && !g.models.some((m) => m.ref === `local:${extraModel.trim()}`)) {
      g.models.unshift({ ref: `local:${extraModel.trim()}`, name: extraModel.trim(), vision: !!extraVision });
    }
    return g;
  }

  /** Models the user can pick, from every configured provider. */
  async models(force = false): Promise<{ configured: boolean; default: string | null; groups: ModelGroup[] }> {
    const ai = this.etude.settings().ai;
    const fb = ai.feedback;
    if (ai.assistantEnabled === false) return { configured: false, default: null, groups: [] };
    // External agents aren't models to pick: they're the brains of agent profiles (settings.agentProfiles).
    if (!force && this.modelCache && Date.now() - this.modelCache.at < 10 * 60_000) return { configured: this.host.configured(), default: this.host.defaultChatModel() ?? this.feedbackRef(), groups: [...this.modelCache.groups] };
    const tasks: Promise<ModelGroup | null>[] = [];
    const acct = accountFor(this.etude);
    if (acct.token() || fb?.kind === "etude-cloud") {
      tasks.push(
        (async () => {
          try {
            const aiSt = await acct.aiStatus();
            if (aiSt?.enabled && Array.isArray(aiSt.models?.chat) && aiSt.models.chat.length) {
              return {
                provider: "etude" as const,
                label: "Etude AI",
                models: aiSt.models.chat.map((m: string | { id: string; name?: string; vision?: boolean }) =>
                  typeof m === "string"
                    ? { ref: `etude:${m}`, name: m, vision: true }
                    : { ref: `etude:${m.id}`, name: m.name ?? m.id, vision: m.vision !== false },
                ),
              };
            }
          } catch {
            if (fb?.kind === "etude-cloud") {
              const m = fb.model || DEFAULT_ETUDE_AI_CHAT_MODEL;
              return { provider: "etude" as const, label: "Etude AI", models: [{ ref: `etude:${m}`, name: m, vision: fb.vision !== false }] };
            }
          }
          return null;
        })(),
      );
    }
    const st = chatGptStatus(this.etude.home);
    if (st.signedIn) {
      tasks.push(
        (async () => {
          const g: ModelGroup = { provider: "chatgpt", label: "ChatGPT", models: [] };
          try {
            g.models = (await listChatGptModels(this.etude.home)).map((m) => ({ ref: `chatgpt:${m.slug}`, name: m.displayName, vision: true }));
          } catch (e) {
            g.error = (e as Error).message;
            if (fb?.kind === "chatgpt") g.models = [{ ref: `chatgpt:${fb.model}`, name: fb.model, vision: true }];
          }
          return g;
        })(),
      );
    }
    for (const spec of DIRECT_PROVIDERS) {
      const fbMatches =
        (spec.kind === "anthropic" && fb?.kind === "anthropic" && (!fb.url || directProviderForUrl(fb.url)?.id === "anthropic")) ||
        (spec.kind === "openai-chat" && fb?.kind === "openai-chat" && directProviderForUrl(fb.url)?.id === spec.id);
      const envName = fbMatches && fb && "apiKeyEnv" in fb && fb.apiKeyEnv ? fb.apiKeyEnv : spec.apiKeyEnv;
      const apiKey = process.env[envName]?.trim();
      if (apiKey) {
        tasks.push(this.listDirectModels(spec, apiKey, fbMatches && fb && "model" in fb ? fb.model : undefined));
      } else if (fbMatches && fb && "model" in fb && fb.model) {
        tasks.push(
          Promise.resolve({
            provider: spec.id,
            label: spec.label,
            models: [{ ref: `${spec.id}:${fb.model}`, name: fb.model, vision: fb.vision !== false }],
          }),
        );
      }
    }
    const orEnv = fb?.kind === "openai-chat" && /openrouter\.ai/.test(fb.url) ? fb.apiKeyEnv : "OPENROUTER_API_KEY";
    if (orEnv && process.env[orEnv]) {
      tasks.push(
        (async () => {
          const g: ModelGroup = { provider: "openrouter", label: "OpenRouter", models: [] };
          try {
            const res = await fetch(this.host.openRouterModelsUrl, { signal: AbortSignal.timeout(15_000) });
            const body = (await res.json()) as { data?: { id: string; name?: string; supported_parameters?: unknown; architecture?: { input_modalities?: unknown } }[] };
            g.models = (body.data ?? [])
              .filter((m) => Array.isArray(m.supported_parameters) && m.supported_parameters.includes("tools"))
              .map((m) => ({ ref: `openrouter:${m.id}`, name: m.name ?? m.id, vision: Array.isArray(m.architecture?.input_modalities) && m.architecture.input_modalities.includes("image") }));
          } catch (e) {
            g.error = `couldn't load OpenRouter's models: ${(e as Error).message}`;
          }
          return g;
        })(),
      );
    }
    const localUrl = ai.localUrl?.trim()
      ? normalizeChatCompletionsUrl(ai.localUrl)
      : fb?.kind === "openai-chat" && isLocalUrl(fb.url)
        ? fb.url
        : "";
    if (localUrl) {
      const fbIsLocal = fb?.kind === "openai-chat" && isLocalUrl(fb.url);
      tasks.push(this.listLocalModels(localUrl, fbIsLocal ? fb.model : undefined, fbIsLocal ? fb.vision : false, fbIsLocal ? fb.apiKeyEnv : undefined));
    }
    const isCustomOpenAi = fb?.kind === "openai-chat" && !/openrouter\.ai/.test(fb.url) && !directProviderForUrl(fb.url) && !isLocalUrl(fb.url);
    const isCustomAnthropic = fb?.kind === "anthropic" && !!fb.url && directProviderForUrl(fb.url)?.id !== "anthropic";
    if (isCustomOpenAi || isCustomAnthropic) {
      let hostLabel = "Custom";
      try {
        hostLabel = new URL(fb.url!).host;
      } catch {
        // Keep the generic label for a nonstandard endpoint.
      }
      tasks.push(Promise.resolve({ provider: "custom" as const, label: hostLabel, models: [{ ref: `custom:${fb.model}`, name: fb.model, vision: !!fb.vision }] }));
    }
    const groups = (await Promise.all(tasks)).filter((g): g is ModelGroup => !!g);
    this.modelCache = { at: Date.now(), groups };
    return { configured: this.host.configured(), default: this.host.defaultChatModel() ?? this.feedbackRef(), groups };
  }
}
