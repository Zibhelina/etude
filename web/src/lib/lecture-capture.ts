import { t } from "@/lib/i18n";
import en from "../../../i18n/locales/en.json";
import { api } from "./api";
import { etudeFetch } from "./transport";
import { blobToAudioPayload, transcribeAudio } from "./voice-dictation";

type Block = Record<string, unknown>;
type Outputs = { transcript: boolean; summary: boolean; visuals: boolean };
type Callbacks = {
  append(blocks: Block[]): Promise<void>;
  status(message: string): void;
  interrupted(): void;
  rescue(file: File): void;
  warning(message: string): void;
};
const paragraph = (value: string) => ({ type: "paragraph", content: [{ type: "text", text: value }] });

const warningKeys = {
  noNotes: "notes.lecture.noNotes",
  noDiagram: "notes.lecture.noDiagram",
  invalidDiagram: "notes.lecture.invalidDiagram",
} as const;

type LectureResponse = {
  blocks: Block[];
  warnings: string[];
  warningCodes?: (keyof typeof warningKeys)[];
  fallbackDiagram?: boolean;
  error?: string;
  code?: string;
};

// The server returns a ready-to-save embed. Only the generated tree has UI labels.
// Replace the first title and root label, leaving all transcript headings untouched.
function localizeOutline(block: Block) {
  const attrs = block.attrs as { html?: string } | undefined;
  if (block.type !== "htmlEmbed" || !attrs?.html) return;
  const title = t("notes.lecture.outline");
  const inline = (text: string) => JSON.stringify(text).replaceAll("<", "\\u003c");
  attrs.html = attrs.html
    .replace("<title>Lecture outline</title>", () => `<title>${title.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</title>`)
    .replace('"title":"Lecture outline"', () => `"title":${inline(title)}`)
    .replace('"root":{"label":"Topics"', () => `"root":{"label":${inline(t("notes.lecture.topics"))}`);
}

export async function generateLecture(transcript: string, outputs: Outputs, callbacks: Pick<Callbacks, "append" | "warning">) {
  // Split at paragraph boundaries where possible; never drop the tail of a long class.
  let offset = 0;
  while (offset < transcript.length) {
    let end = Math.min(offset + 60000, transcript.length);
    if (end < transcript.length) {
      const boundary = transcript.lastIndexOf("\n", end);
      if (boundary > offset) end = boundary;
    }
    const res = await etudeFetch("/api/agent/lecture", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ summary: outputs.summary, visuals: outputs.visuals, transcript: transcript.slice(offset, end) }),
    });
    const result = await res.json() as LectureResponse;
    if (!res.ok) {
      if (result.code === "lecture_unreadable" || result.error === en["notes.lecture.unreadable"]) throw new Error(t("notes.lecture.unreadable"));
      throw new Error(result.error || `${t("notes.lecture.failed")} (${res.status})`);
    }
    if (result.fallbackDiagram) result.blocks.forEach(localizeOutline);
    if (result.blocks.length) await callbacks.append(result.blocks);
    for (const [index, warning] of result.warnings.entries()) {
      const code = result.warningCodes?.[index];
      // Older servers only send English messages.
      const key = code && Object.hasOwn(warningKeys, code) ? warningKeys[code] : Object.values(warningKeys).find(k => en[k] === warning);
      callbacks.warning(key ? t(key) : warning);
    }
    offset = end;
  }
}

async function processSpeech(clips: Blob[], model: string, outputs: Outputs, callbacks: Callbacks) {
  const parts: string[] = [];
  for (const [i, clip] of clips.entries()) {
    callbacks.status(t("notes.lecture.progress", { n: i + 1, total: clips.length }));
    const payload = await blobToAudioPayload(clip);
    const text = await transcribeAudio({ ...payload, model });
    if (!text) continue;
    if (outputs.transcript && !outputs.summary && !outputs.visuals) {
      const blocks: Block[] = text.split(/\n+/).filter(Boolean).map(paragraph);
      if (!parts.length) blocks.unshift({ type: "heading", attrs: { level: 2 }, content: paragraph(t("notes.lecture.transcript")).content });
      await callbacks.append(blocks);
    }
    parts.push(text);
  }
  if (!parts.length) throw new Error(t("notes.lecture.silent"));
  if (outputs.summary || outputs.visuals) {
    if (outputs.transcript) await callbacks.append([{ type: "details", content: [
      { type: "detailsSummary", content: paragraph(t("notes.lecture.transcript")).content },
      { type: "detailsContent", content: parts.flatMap(p => p.split(/\n+/).filter(Boolean).map(paragraph)) },
    ] }]);
    callbacks.status(outputs.summary && outputs.visuals ? t("notes.lecture.create") : t(outputs.summary ? "notes.lecture.summary" : "notes.lecture.visuals") + "…");
    await generateLecture(parts.join("\n\n"), outputs, callbacks);
  }
}

export async function startLecture(outputs: Outputs, callbacks: Callbacks, model: string | null) {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") throw new Error(t("notes.lecture.mic"));
  const ai = outputs.transcript || outputs.summary || outputs.visuals;
  if (ai && !model) throw new Error(t("notes.lecture.choose"));
  const mimeType = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/ogg;codecs=opus", "audio/webm;codecs=opus"].find(m => MediaRecorder.isTypeSupported(m));
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const release = () => stream.getTracks().forEach(t => t.stop());
  const original: Blob[] = [], clips: Blob[] = [];
  let timer: number | undefined, stopping = false, interrupted = false;
  const interrupt = () => {
    if (stopping || interrupted) return;
    interrupted = true;
    callbacks.interrupted();
  };
  // A timeslice is not a playable file. Keep the original continuous and start independent,
  // decodable speech clips below the transcription upload limit (16 kHz mono WAV).
  function record(target: Blob[], continuous: boolean) {
    const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: continuous ? 64000 : 32000 });
    let requested = false;
    const done = new Promise<void>(resolve => {
      recorder.ondataavailable = e => { if (e.data.size) target.push(e.data); };
      recorder.onstop = () => { resolve(); if (!requested) interrupt(); };
      recorder.onerror = interrupt;
    });
    // Chromium reports only the first MP4 fragment's duration when a timeslice is used.
    recorder.start();
    return { recorder, close() {
      requested = true;
      if (recorder.state !== "inactive") recorder.stop();
      return done;
    } };
  }
  let main: ReturnType<typeof record> | undefined, speech: ReturnType<typeof record> | undefined;
  const pending: Promise<void>[] = [];
  function rotate() {
    if (!speech || stopping || speech.recorder.state !== "recording") return;
    pending.push(speech.close());
    try { speech = record(clips, false); } catch { interrupt(); }
  }
  try {
    main = record(original, true);
    if (ai) {
      speech = record(clips, false);
      timer = window.setInterval(rotate, 240000);
    }
    stream.getAudioTracks().forEach(t => t.addEventListener("ended", interrupt));
  } catch (error) {
    stopping = true;
    void main?.close();
    release();
    throw error;
  }
  const master = main;
  return {
    pause() { master.recorder.pause(); speech?.recorder.pause(); },
    resume() { master.recorder.resume(); speech?.recorder.resume(); },
    async stop() {
      if (stopping) return;
      stopping = true;
      window.clearInterval(timer);
      try { await Promise.all([...pending, master.close(), speech?.close()]); } finally { release(); }
      if (!original.length) throw new Error(t("notes.lecture.empty"));
      const type = original[0].type || master.recorder.mimeType;
      const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
      const file = new File(original, `lecture-${Date.now()}.${ext}`, { type });
      try {
        const media = await api.uploadMedia(file);
        await callbacks.append([{ type: "noteVideo", attrs: { src: media.url, audio: true } }]);
      } catch (e) {
        callbacks.rescue(file);
        throw e;
      }
      if (interrupted) callbacks.warning(t("notes.lecture.interrupted"));
      if (ai && model) {
        try { await processSpeech(clips, model, outputs, callbacks); }
        catch (e) { throw new Error(`${t("notes.lecture.saved")} ${e instanceof Error ? e.message : String(e)}`); }
      }
    },
  };
}
