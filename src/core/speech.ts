import type { Etude } from "./engine.ts";
import { EtudeError } from "./errors.ts";
import { aiProviderId, aiProviderName } from "./ai.ts";
import {
  createSpeechCatalog, speakOpenRouter, transcribeGemini, transcribeMultipart, transcribeOpenRouter, transcribeVoxtype,
  type SpeechFailure, type Transcript,
} from "./speech-providers.ts";

export interface TranscribeInput {
  data?: unknown;
  format?: unknown;
  model?: unknown;
  localUrl?: unknown;
  localModel?: unknown;
}

export interface SpeakInput {
  text?: unknown;
  model?: unknown;
  voice?: unknown;
}

const allowedFormats = new Set(["wav", "mp3", "m4a", "webm", "ogg", "aac", "flac"]);

export function createSpeech(etude: Etude) {
  const { sttModels, ttsModels, hasVoxtype } = createSpeechCatalog();
  const remoteConsentNeeded = (url: string, what: "audio" | "text"): SpeechFailure | null => {
    if (!etude.requireAiConsent) return null;
    const provider = aiProviderId({ kind: "openai-chat", url });
    const consent = etude.settings().aiConsent;
    if (!provider || (Object.hasOwn(consent, provider) && consent[provider])) return null;
    const name = aiProviderName(provider);
    return {
      status: 409,
      code: "ai_consent",
      provider,
      error: `Etude needs your OK before it sends your ${what} to ${name}. Agree when the app asks, or in Settings → AI grading.`,
    };
  };

  async function transcribe(b: TranscribeInput): Promise<Transcript> {
    const data = typeof b.data === "string" ? b.data.trim() : "";
    const model = typeof b.model === "string" && b.model.trim() ? b.model.trim() : "elevenlabs/scribe-v2";
    const fmtRaw = typeof b.format === "string" ? b.format.toLowerCase().trim() : "wav";
    const format = allowedFormats.has(fmtRaw) ? fmtRaw : "wav";
    if (!data) throw new EtudeError("audio data is required", 400);
    if (data.length > 24 * 1024 * 1024) throw new EtudeError("audio clip is too large (max ~18 MB)", 413);

    const clip = { data, format };
    if (model === "local/voxtype") {
      if (!hasVoxtype()) return { error: "Local voxtype is not installed on this server.", status: 400 };
      try {
        return { text: await transcribeVoxtype(clip) };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { error: `Local transcription failed: ${msg.slice(0, 200)}`, status: 500 };
      }
    }

    if (model === "local/custom") {
      const rawUrl = typeof b.localUrl === "string" ? b.localUrl.trim() : "";
      const localModel = typeof b.localModel === "string" ? b.localModel.trim() : "whisper-1";
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(rawUrl || "http://127.0.0.1:8000/v1/audio/transcriptions");
      } catch {
        return { error: "Invalid local server URL.", status: 400 };
      }
      const host = parsedUrl.hostname.replace(/^\[|\]$/g, "").toLowerCase();
      if (parsedUrl.protocol !== "http:" || !["127.0.0.1", "localhost", "::1"].includes(host)) {
        return { error: "Local server URL must be http://127.0.0.1 or http://localhost.", status: 400 };
      }
      const customConsent = remoteConsentNeeded(parsedUrl.toString(), "audio");
      if (customConsent) return customConsent;
      try {
        return await transcribeMultipart(clip, parsedUrl.toString(), localModel);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { error: `Couldn't reach local server at ${parsedUrl.origin}: ${msg.slice(0, 160)}`, status: 502 };
      }
    }

    if (model.startsWith("direct:groq/")) {
      const url = "https://api.groq.com/openai/v1/audio/transcriptions";
      const need = remoteConsentNeeded(url, "audio");
      if (need) return need;
      const apiKey = process.env.GROQ_API_KEY?.trim();
      if (!apiKey) return { error: "Groq API key (GROQ_API_KEY) is not configured.", needsKey: true, status: 400 };
      return transcribeMultipart(clip, url, model.slice("direct:groq/".length), apiKey);
    }

    if (model.startsWith("direct:openai/")) {
      const url = "https://api.openai.com/v1/audio/transcriptions";
      const need = remoteConsentNeeded(url, "audio");
      if (need) return need;
      const apiKey = process.env.OPENAI_API_KEY?.trim();
      if (!apiKey) return { error: "OpenAI API key (OPENAI_API_KEY) is not configured.", needsKey: true, status: 400 };
      return transcribeMultipart(clip, url, model.slice("direct:openai/".length), apiKey);
    }

    if (model.startsWith("direct:gemini/")) {
      const gModel = encodeURIComponent(model.slice("direct:gemini/".length));
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${gModel}:generateContent`;
      const need = remoteConsentNeeded(url, "audio");
      if (need) return need;
      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) return { error: "Gemini API key (GEMINI_API_KEY) is not configured.", needsKey: true, status: 400 };
      return transcribeGemini(clip, url, apiKey);
    }

    const openRouterUrl = "https://openrouter.ai/api/v1/audio/transcriptions";
    const need = remoteConsentNeeded(openRouterUrl, "audio");
    if (need) return need;
    const key = process.env.OPENROUTER_API_KEY?.trim();
    const result = key
      ? await transcribeOpenRouter(clip, openRouterUrl, model, key)
      : { error: "OpenRouter API key is not configured.", needsKey: true, status: 400 };
    if ("error" in result && (!key || result.status === 402) && hasVoxtype()) {
      try {
        return { text: await transcribeVoxtype(clip), model: "local/voxtype" };
      } catch {
        // Preserve the original provider error if the offline fallback also fails.
        return result;
      }
    }
    return result;
  }

  async function speak(b: SpeakInput) {
    const rawInput = typeof b.text === "string" ? b.text.trim() : "";
    if (!rawInput) throw new EtudeError("text is required", 400);
    const url = "https://openrouter.ai/api/v1/audio/speech";
    const need = remoteConsentNeeded(url, "text");
    if (need) return need;
    const key = process.env.OPENROUTER_API_KEY?.trim();
    if (!key) {
      return { error: "OpenRouter API key is not configured.", needsKey: true, status: 400 };
    }
    const input = rawInput.slice(0, 12_000);
    const model = typeof b.model === "string" && b.model.trim() ? b.model.trim() : "elevenlabs/eleven-v4-turbo";
    const voice = typeof b.voice === "string" && b.voice.trim() ? b.voice.trim() : undefined;
    return speakOpenRouter(url, key, model, input, voice);
  }

  return { sttModels, ttsModels, transcribe, speak };
}
