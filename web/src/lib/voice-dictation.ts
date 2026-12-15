import { t } from "@/lib/i18n";
// Real mobile & web voice dictation backed by OpenRouter Speech-to-Text (/api/v1/audio/transcriptions).
// Records via MediaRecorder, encodes to compact 16 kHz mono WAV for universal model compatibility,
// and sends base64 audio through Etude's /api/agent/stt/transcribe route (works on desktop server & iOS worker).
import { api } from "@/lib/api";
import { etudeFetch } from "@/lib/transport";
import { aiProviderId } from "../../../src/core/ai-providers.ts";

export interface SttModel {
  id: string;
  name: string;
}

export interface SttKeys {
  openrouter: boolean;
  openai: boolean;
  groq: boolean;
  gemini: boolean;
}

export interface SttCatalog {
  hasKey: boolean;
  keys?: SttKeys;
  models: SttModel[];
}

const STORAGE_KEY = "etude.stt.model";
const LOCAL_URL_KEY = "etude.stt.localUrl";
const LOCAL_MODEL_KEY = "etude.stt.localModel";

export const RECOMMENDED_STT_IDS = [
  "elevenlabs/scribe-v2",
  "google/gemini-3.5-transcribe",
  "mistralai/voxtral-small-transcribe-3-0",
  "x-ai/grok-stt-2.0",
  "openai/gpt-4o-transcribe",
  "openai/gpt-4o-mini-transcribe",
  "openai/whisper-large-v3",
];

const FALLBACK_MODELS: SttModel[] = [
  { id: "elevenlabs/scribe-v2", name: "ElevenLabs: Scribe v2" },
  { id: "google/gemini-3.5-transcribe", name: "Google: Gemini 3.5 Transcribe" },
  { id: "mistralai/voxtral-small-transcribe-3-0", name: "Mistral: Voxtral Small Transcribe 3" },
  { id: "mistralai/voxtral-mini-transcribe-3-0", name: "Mistral: Voxtral Mini Transcribe 3" },
  { id: "x-ai/grok-stt-2.0", name: "Grok STT 2.0" },
  { id: "openai/gpt-4o-transcribe", name: "OpenAI: GPT-4o Transcribe" },
  { id: "openai/gpt-4o-mini-transcribe", name: "OpenAI: GPT-4o Mini Transcribe" },
  { id: "openai/whisper-large-v3", name: "OpenAI: Whisper Large v3" },
];

export function getSavedSttModel(): string | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY)?.trim();
    return v || null;
  } catch {
    return null;
  }
}

export function saveSttModel(id: string | null) {
  try {
    if (id && id.trim()) localStorage.setItem(STORAGE_KEY, id.trim());
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors in private mode
  }
}

export const isLocalSttModel = (id: string | null | undefined) => !!id && id.startsWith("local/");
export const isDirectSttModel = (id: string | null | undefined) => !!id && id.startsWith("direct:");

/** Remote AI provider id that a speech-to-text model sends audio to, or null when nothing leaves this machine. */
export function sttProviderId(model: string | null | undefined, localUrl?: string): string | null {
  if (!model || model === "local/voxtype") return null;
  if (model === "local/custom") {
    return aiProviderId({ kind: "openai-chat", url: localUrl?.trim() || getSavedLocalSttUrl() });
  }
  if (model.startsWith("direct:groq/")) return "api.groq.com";
  if (model.startsWith("direct:openai/")) return "api.openai.com";
  if (model.startsWith("direct:gemini/")) return "generativelanguage.googleapis.com";
  return "openrouter.ai";
}

export function getSavedLocalSttUrl(): string {
  try {
    return localStorage.getItem(LOCAL_URL_KEY)?.trim() || "http://127.0.0.1:8000/v1/audio/transcriptions";
  } catch {
    return "http://127.0.0.1:8000/v1/audio/transcriptions";
  }
}

export function saveLocalSttUrl(url: string) {
  try {
    const v = url.trim();
    if (v) localStorage.setItem(LOCAL_URL_KEY, v);
    else localStorage.removeItem(LOCAL_URL_KEY);
  } catch {}
}

export function getSavedLocalSttModel(): string {
  try {
    return localStorage.getItem(LOCAL_MODEL_KEY)?.trim() || "whisper-1";
  } catch {
    return "whisper-1";
  }
}

export function saveLocalSttModel(model: string) {
  try {
    const v = model.trim();
    if (v) localStorage.setItem(LOCAL_MODEL_KEY, v);
    else localStorage.removeItem(LOCAL_MODEL_KEY);
  } catch {}
}

export function sortSttModels(models: SttModel[]): SttModel[] {
  const rank = new Map(RECOMMENDED_STT_IDS.map((id, idx) => [id, idx]));
  return [...models].sort((a, b) => {
    const la = isLocalSttModel(a.id) ? -1 : 0;
    const lb = isLocalSttModel(b.id) ? -1 : 0;
    if (la !== lb) return la - lb;
    const ra = rank.get(a.id) ?? 999;
    const rb = rank.get(b.id) ?? 999;
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name);
  });
}

export async function fetchSttCatalog(): Promise<SttCatalog> {
  try {
    const res = await etudeFetch("/api/agent/stt/models");
    if (res.ok) {
      const data = (await res.json()) as { hasKey?: boolean; keys?: SttKeys; models?: SttModel[] };
      return {
        hasKey: !!data.hasKey,
        keys: data.keys,
        models: sortSttModels(Array.isArray(data.models) && data.models.length ? data.models : FALLBACK_MODELS),
      };
    }
  } catch {
    // Fall through to client fallback (e.g. talking to an older server).
  }

  let hasKey = false;
  try {
    const s = (await api.settings()) as { keyStatus?: Record<string, boolean> };
    hasKey = !!s?.keyStatus?.OPENROUTER_API_KEY;
  } catch {
    hasKey = false;
  }

  try {
    const res = await fetch("https://openrouter.ai/api/v1/audio/transcriptions/models");
    if (res.ok) {
      const json = (await res.json()) as { data?: { id?: string; name?: string }[] } | { id?: string; name?: string }[];
      const raw = Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : [];
      const list = raw
        .filter((m): m is { id: string; name?: string } => typeof m?.id === "string" && m.id.length > 0)
        .map((m) => ({ id: m.id, name: typeof m.name === "string" && m.name.trim() ? m.name.trim() : m.id }));
      if (list.length) return { hasKey, models: sortSttModels(list) };
    }
  } catch {
    // Ignore
  }

  return { hasKey, models: sortSttModels(FALLBACK_MODELS) };
}

export async function transcribeAudio(opts: { data: string; format: string; model: string }, signal?: AbortSignal): Promise<string> {
  const payload =
    opts.model === "local/custom"
      ? { ...opts, localUrl: getSavedLocalSttUrl(), localModel: getSavedLocalSttModel() }
      : opts;
  const res = await etudeFetch("/api/agent/stt/transcribe", {
    signal,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  let json: { text?: string; error?: string; needsKey?: boolean; code?: string; provider?: string } | null = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  if (!res.ok) {
    const err = new Error(json?.error || `Transcription failed (${res.status})`) as Error & { needsKey?: boolean; code?: string; provider?: string };
    if (json?.needsKey) err.needsKey = true;
    if (json?.code) err.code = json.code;
    if (json?.provider) err.provider = json.provider;
    throw err;
  }
  return typeof json?.text === "string" ? json.text.trim() : "";
}

/** Downsamples any decoded AudioBuffer into a tiny 16 kHz mono 16-bit PCM WAV buffer. */
function encodeWav16k(buffer: AudioBuffer, start = 0, end = buffer.length): ArrayBuffer {
  const targetRate = 16000;
  const srcRate = buffer.sampleRate;
  const ch = buffer.numberOfChannels;
  const srcLen = end - start;
  // Mix down to mono
  const mono = new Float32Array(srcLen);
  for (let c = 0; c < ch; c++) {
    const data = buffer.getChannelData(c).subarray(start, end);
    for (let i = 0; i < srcLen; i++) mono[i] += data[i] / ch;
  }
  const ratio = srcRate / targetRate;
  const outLen = Math.max(1, Math.floor(srcLen / ratio));
  const pcm = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(srcLen - 1, i0 + 1);
    const frac = pos - i0;
    const sample = Math.max(-1, Math.min(1, mono[i0] * (1 - frac) + mono[i1] * frac));
    pcm[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  const wav = new ArrayBuffer(44 + pcm.byteLength);
  const view = new DataView(wav);
  const str = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  str(0, "RIFF");
  view.setUint32(4, 36 + pcm.byteLength, true);
  str(8, "WAVE");
  str(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  str(36, "data");
  view.setUint32(40, pcm.byteLength, true);
  new Int16Array(wav, 44).set(pcm);
  return wav;
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunks: string[] = [];
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + step)));
  }
  return btoa(chunks.join(""));
}

export async function transcribeSavedAudio(src: string, model: string, signal: AbortSignal, progress: (label: string) => void) {
  const res = await fetch(src, { signal });
  if (!res.ok) throw new Error(t("notes.lecture.unavailable"));
  const ctx = new OfflineAudioContext(1, 1, 16000);
  const decoded = await ctx.decodeAudioData(await res.arrayBuffer());
  const step = 240 * decoded.sampleRate;
  const parts: string[] = [];
  for (let i = 0; i < decoded.length; i += step) {
    signal.throwIfAborted();
    progress(t("notes.lecture.progress", { n: i / step + 1, total: Math.ceil(decoded.length / step) }));
    const data = arrayBufferToBase64(encodeWav16k(decoded, i, Math.min(i + step, decoded.length)));
    const text = await transcribeAudio({ data, format: "wav", model }, signal);
    if (text) parts.push(text);
  }
  return parts;
}

export async function blobToAudioPayload(blob: Blob): Promise<{ data: string; format: string }> {
  const rawBuf = await blob.arrayBuffer();
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      try {
        const decoded = await ctx.decodeAudioData(rawBuf.slice(0));
        const wav = encodeWav16k(decoded);
        return { data: arrayBufferToBase64(wav), format: "wav" };
      } finally {
        void ctx.close().catch(() => {});
      }
    }
  } catch {
    // Fall back to sending native container format if decodeAudioData fails.
  }
  const mime = (blob.type || "").toLowerCase();
  const format = mime.includes("mp4") || mime.includes("m4a")
    ? "m4a"
    : mime.includes("ogg")
      ? "ogg"
      : mime.includes("wav")
        ? "wav"
        : mime.includes("mpeg") || mime.includes("mp3")
          ? "mp3"
          : "webm";
  return { data: arrayBufferToBase64(rawBuf), format };
}

export interface ActiveRecording {
  stop(): Promise<{ data: string; format: string } | null>;
  cancel(): void;
}

export async function startVoiceRecording(onLevel?: (level: number) => void): Promise<ActiveRecording> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    throw new Error("Microphone recording isn't available on this device.");
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });

  const mimeChoices = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
  const mimeType = mimeChoices.find((m) => {
    try {
      return MediaRecorder.isTypeSupported(m);
    } catch {
      return false;
    }
  });

  const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  let raf = 0;
  let audioCtx: AudioContext | null = null;
  if (onLevel) {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        audioCtx = new AudioCtx();
        const src = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) {
            const v = (data[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / data.length);
          onLevel(Math.min(1, rms * 4.5));
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      }
    } catch {
      // Non-fatal: recording still works without live waveform level.
    }
  }

  const cleanup = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (audioCtx) {
      void audioCtx.close().catch(() => {});
      audioCtx = null;
    }
    for (const t of stream.getTracks()) t.stop();
  };

  recorder.start(200);

  return {
    cancel() {
      try {
        if (recorder.state !== "inactive") recorder.stop();
      } catch {
        // Ignore
      }
      cleanup();
    },
    stop() {
      return new Promise((resolve) => {
        if (recorder.state === "inactive") {
          cleanup();
          resolve(null);
          return;
        }
        recorder.onstop = async () => {
          cleanup();
          if (!chunks.length) {
            resolve(null);
            return;
          }
          const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || "audio/webm" });
          if (blob.size < 256) {
            resolve(null);
            return;
          }
          try {
            resolve(await blobToAudioPayload(blob));
          } catch {
            resolve(null);
          }
        };
        try {
          recorder.stop();
        } catch {
          cleanup();
          resolve(null);
        }
      });
    },
  };
}

// ============================================================================
// TEXT-TO-SPEECH ("READ ALOUD") VIA OPENROUTER OR DEVICE VOICE
// ============================================================================

export interface TtsModel {
  id: string;
  name: string;
  voices: string[];
}

export interface TtsCatalog {
  hasKey: boolean;
  models: TtsModel[];
}

export const DEVICE_TTS_ID = "device";
const TTS_MODEL_KEY = "etude.tts.model";
const TTS_VOICE_KEY = "etude.tts.voice";

export const RECOMMENDED_TTS_IDS = [
  "elevenlabs/eleven-v4-turbo",
  "elevenlabs/eleven-v4",
  "google/gemini-3.8-flash-tts",
  "x-ai/grok-voice-tts-1.0",
  "minimax/speech-2.8-turbo",
  "mistralai/voxtral-mini-tts-3-0",
  "hexgrad/kokoro-82m",
];

const FALLBACK_TTS_MODELS: TtsModel[] = [
  { id: "elevenlabs/eleven-v4-turbo", name: "ElevenLabs: Eleven v4 Turbo", voices: ["george", "sarah", "adam", "alice", "bella", "charlie", "liam", "lily"] },
  { id: "elevenlabs/eleven-v4", name: "ElevenLabs: Eleven v4", voices: ["george", "sarah", "adam", "alice", "bella", "charlie", "liam", "lily"] },
  { id: "google/gemini-3.8-flash-tts", name: "Google: Gemini 3.8 Flash TTS", voices: ["Zephyr", "Puck", "Charon", "Kore", "Fenrir", "Aoede"] },
  { id: "x-ai/grok-voice-tts-1.0", name: "Grok Voice TTS 1.0", voices: ["eve", "ara", "rex", "sal", "leo"] },
  { id: "minimax/speech-2.8-turbo", name: "MiniMax: Speech 2.8 Turbo", voices: ["English_expressive_narrator", "English_radiant_girl", "English_magnetic_voiced_man"] },
  { id: "mistralai/voxtral-mini-tts-3-0", name: "Mistral: Voxtral TTS 3", voices: ["en_paul_neutral", "en_paul_happy"] },
  { id: "hexgrad/kokoro-82m", name: "Kokoro 82M", voices: ["af_heart", "af_bella", "af_alloy", "am_adam"] },
];

export function getSavedTtsModel(): string | null {
  try {
    const v = localStorage.getItem(TTS_MODEL_KEY)?.trim();
    return v || null;
  } catch {
    return null;
  }
}

export function saveTtsModel(id: string | null) {
  try {
    if (id && id.trim()) localStorage.setItem(TTS_MODEL_KEY, id.trim());
    else localStorage.removeItem(TTS_MODEL_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getSavedTtsVoice(): string | null {
  try {
    const v = localStorage.getItem(TTS_VOICE_KEY)?.trim();
    return v || null;
  } catch {
    return null;
  }
}

export function saveTtsVoice(voice: string | null) {
  try {
    if (voice && voice.trim()) localStorage.setItem(TTS_VOICE_KEY, voice.trim());
    else localStorage.removeItem(TTS_VOICE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function sortTtsModels(models: TtsModel[]): TtsModel[] {
  const rank = new Map(RECOMMENDED_TTS_IDS.map((id, idx) => [id, idx]));
  return [...models].sort((a, b) => {
    const ra = rank.get(a.id) ?? 999;
    const rb = rank.get(b.id) ?? 999;
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name);
  });
}

export async function fetchTtsCatalog(): Promise<TtsCatalog> {
  try {
    const res = await etudeFetch("/api/agent/tts/models");
    if (res.ok) {
      const data = (await res.json()) as { hasKey?: boolean; models?: TtsModel[] };
      return {
        hasKey: !!data.hasKey,
        models: sortTtsModels(Array.isArray(data.models) && data.models.length ? data.models : FALLBACK_TTS_MODELS),
      };
    }
  } catch {
    // Fall through to public OpenRouter catalog fallback.
  }

  let hasKey = false;
  try {
    const s = (await api.settings()) as { keyStatus?: Record<string, boolean> };
    hasKey = !!s?.keyStatus?.OPENROUTER_API_KEY;
  } catch {
    hasKey = false;
  }

  try {
    const res = await fetch("https://openrouter.ai/api/v1/audio/speech/models");
    if (res.ok) {
      const json = (await res.json()) as {
        data?: {
          id?: string;
          name?: string;
          output_modalities?: { supported_parameters?: { voice?: { values?: unknown[] } } }[];
        }[];
      };
      const raw = Array.isArray(json?.data) ? json.data : [];
      const list: TtsModel[] = raw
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
      if (list.length) return { hasKey, models: sortTtsModels(list) };
    }
  } catch {
    // Ignore
  }

  return { hasKey, models: sortTtsModels(FALLBACK_TTS_MODELS) };
}

export async function synthesizeSpeech(opts: { text: string; model: string; voice?: string | null; signal?: AbortSignal }): Promise<Blob> {
  const res = await etudeFetch("/api/agent/tts/speak", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: opts.signal,
    body: JSON.stringify({
      text: opts.text,
      model: opts.model,
      ...(opts.voice ? { voice: opts.voice } : {}),
    }),
  });
  if (!res.ok) {
    const raw = await res.text();
    let json: { error?: string; needsKey?: boolean; code?: string; provider?: string } | null = null;
    try {
      json = JSON.parse(raw);
    } catch {
      json = null;
    }
    const err = new Error(json?.error || `Read aloud failed (${res.status})`) as Error & { needsKey?: boolean; code?: string; provider?: string };
    if (json?.needsKey) err.needsKey = true;
    if (json?.code) err.code = json.code;
    if (json?.provider) err.provider = json.provider;
    throw err;
  }
  return await res.blob();
}
