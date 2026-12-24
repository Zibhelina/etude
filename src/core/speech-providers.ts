import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface SpeechFailure {
  status: number;
  error: string;
  code?: string;
  provider?: string;
  needsKey?: boolean;
}

export interface AudioClip {
  data: string;
  format: string;
}

export type Transcript = { text: string; model?: string } | SpeechFailure;

const runVoxtype = (filePath: string) =>
  new Promise<string>((resolve, reject) => {
    const child = spawn("voxtype", ["transcribe", filePath], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("timed out after 45s"));
    }, 45_000);
    timer.unref?.();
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
export const parseVoxtypeStdout = (stdout: string) => {
  const lines = stdout.replace(/\r/g, "").split("\n");
  const procIdx = lines.findIndex((l) => /^Processing \d+ samples\b/.test(l.trim()));
  const rest = procIdx >= 0 ? lines.slice(procIdx + 1) : lines.filter((l) => !/^(Loading audio file:|Audio format:|Processing )/.test(l.trim()));
  return rest.join("\n").trim();
};

export async function transcribeVoxtype({ data, format }: AudioClip, run = runVoxtype) {
  const tmp = join(tmpdir(), `etude-stt-${randomBytes(8).toString("hex")}.${format}`);
  try {
    writeFileSync(tmp, Buffer.from(data, "base64"), { mode: 0o600, flag: "wx" });
    const stdout = await run(tmp);
    return parseVoxtypeStdout(stdout);
  } finally {
    rmSync(tmp, { force: true });
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const looksLikeJson = (raw: string) => /^\s*(?:\{|\[)/.test(raw);

const looksLikeScalar = (raw: string) => /^\s*(?:"|-?\d|null|true|false)/.test(raw);
const looksLikeMarkup = (raw: string) => /^\s*<[!?/a-z]/i.test(raw);

function jsonScalar(raw: string) {
  try {
    JSON.parse(raw);
    return true;
  } catch (e) {
    if (e instanceof SyntaxError) return false;
    throw e;
  }
}

function readEnvelope(res: Response, provider: string, raw: string) {
  let body: unknown;
  const json = /json/i.test(res.headers.get("content-type") ?? "") || looksLikeJson(raw);
  if (json) {
    try {
      body = JSON.parse(raw);
    } catch {
      if (res.ok) return { failure: { status: 502, error: `Invalid ${provider} JSON response` } };
    }
  }
  const error = record(body) ? body.error : undefined;
  if (!res.ok || (error != null && error !== false) || (record(body) && typeof body.message === "string")) {
    const message = (record(error) ? error.message : error) ?? (record(body) ? body.message : undefined);
    const status = res.ok ? 502 : res.status;
    const detail = typeof message === "string" && message.trim() ? message : !res.ok && raw.slice(0, 200);
    return { failure: { status, error: detail || `${provider} error (${status})` } };
  }
  return { body, raw };
}

/** Asks a provider and reads its whole answer. No network, no DNS or no answer in time is a failure to report, not a bug. */
async function ask<T>(provider: string, url: string, init: RequestInit, read: (res: Response) => Promise<T>): Promise<{ res: Response; data: T } | { failure: SpeechFailure; cause: unknown }> {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
    return { res, data: await read(res) };
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return { failure: { status: 502, error: timedOut ? `${provider} didn't answer in time.` : `Couldn't reach ${provider}. Check your internet connection.` }, cause: e };
  }
}

export async function transcribeMultipart({ data, format }: AudioClip, url: string, modelName: string, apiKey?: string): Promise<Transcript> {
  const bytes = Buffer.from(data, "base64");
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: `audio/${format}` }), `audio.${format}`);
  if (modelName) form.append("model", modelName);
  const headers: Record<string, string> = {};
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const asked = await ask("the transcription service", url, { method: "POST", headers, body: form }, (r) => r.text());
  if ("failure" in asked) {
    // Without a key it's a server on this computer, and the caller says which one.
    if (!apiKey) throw asked.cause;
    return asked.failure;
  }
  const { res } = asked;
  const { body, raw, failure } = readEnvelope(res, "Transcription", asked.data);
  if (failure) return failure;
  const mime = res.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  const plain = !mime || mime === "text/plain";
  if ((plain || mime === "application/json" || mime.endsWith("+json")) && record(body) && typeof body.text === "string") {
    return { text: body.text.trim() };
  }
  if (plain && body === undefined && !looksLikeMarkup(raw) && (mime || !looksLikeScalar(raw) || !jsonScalar(raw))) return { text: raw.trim() };
  return { status: 502, error: "Invalid transcription response" };
}

export async function transcribeGemini({ data, format }: AudioClip, url: string, apiKey: string): Promise<Transcript> {
  const asked = await ask("Gemini", url, {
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
  }, (r) => r.text());
  if ("failure" in asked) return asked.failure;
  const { body, failure } = readEnvelope(asked.res, "Gemini", asked.data);
  if (failure) return failure;
  const candidate: unknown = record(body) && Array.isArray(body.candidates) ? body.candidates[0] : undefined;
  const parts: unknown = record(candidate) && record(candidate.content) ? candidate.content.parts : undefined;
  if (!Array.isArray(parts) || !parts.length) return { status: 502, error: "Invalid Gemini transcript" };
  let text = "";
  for (const part of parts as unknown[]) {
    if (!record(part) || typeof part.text !== "string") return { status: 502, error: "Invalid Gemini transcript" };
    text += part.text;
  }
  return { text: text.trim() };
}

export async function transcribeOpenRouter({ data, format }: AudioClip, openRouterUrl: string, model: string, key: string): Promise<Transcript> {
  const asked = await ask("OpenRouter", openRouterUrl, {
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
  }, (r) => r.text());
  if ("failure" in asked) return asked.failure;
  const { body, failure } = readEnvelope(asked.res, "OpenRouter", asked.data);
  if (failure) return failure;
  // The audio endpoint returns text directly. Chat-compatible providers wrap it in a choice.
  const choice: unknown = record(body) && Array.isArray(body.choices) ? body.choices[0] : undefined;
  const text = record(body) && body.text !== undefined ? body.text
    : record(choice) && record(choice.message) ? choice.message.content : undefined;
  return typeof text === "string" ? { text: text.trim() } : { status: 502, error: "Invalid OpenRouter transcript" };
}

export async function speakOpenRouter(url: string, key: string, model: string, input: string, voice?: string): Promise<{ audio: ArrayBuffer; contentType: string } | SpeechFailure> {
  const payload: Record<string, unknown> = {
    model,
    input,
    response_format: "mp3",
  };
  if (voice) payload.voice = voice;

  const asked = await ask("OpenRouter", url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://etude.study",
      "X-Title": "Etude",
    },
    body: JSON.stringify(payload),
  }, (r) => r.arrayBuffer());
  if ("failure" in asked) return asked.failure;
  const { res, data: audio } = asked;
  const contentType = res.headers.get("content-type") || "audio/mpeg";
  // Some gateways label JSON errors as binary. Avoid decoding the entire audio stream on success.
  const decoder = new TextDecoder();
  const prefix = decoder.decode(new Uint8Array(audio).subarray(0, 128)).trimStart();
  if (!res.ok || /json|xml|^text\//i.test(contentType) || !prefix || looksLikeJson(prefix) || looksLikeMarkup(prefix)) {
    const { failure } = readEnvelope(res, "OpenRouter TTS", decoder.decode(audio));
    return failure ?? { status: 502, error: "Invalid OpenRouter audio response" };
  }
  if (looksLikeScalar(prefix) && jsonScalar(decoder.decode(audio))) {
    return { status: 502, error: "OpenRouter returned JSON instead of audio" };
  }
  return { audio, contentType };
}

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

// Probe and model caches belong to one app instance.
export function createSpeechCatalog() {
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
  let sttCache: { at: number; models: { id: string; name: string }[] } | null = null;
  let ttsCache: { at: number; models: { id: string; name: string; voices: string[] }[] } | null = null;

  async function sttModels() {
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
    return { hasKey, keys, models: [...localModels, ...DIRECT_STT_MODELS, ...(sttCache?.models ?? FALLBACK_STT_MODELS)] };
  }

  async function ttsModels() {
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
    return { hasKey, models: ttsCache?.models ?? FALLBACK_TTS_MODELS };
  }

  return { hasVoxtype, sttModels, ttsModels };
}
