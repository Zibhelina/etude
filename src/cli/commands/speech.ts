import { agentFor, AgentError } from "../../core/agent.ts";
import { EtudeError } from "../../core/errors.ts";
import { createSpeech } from "../../core/speech.ts";
import type { SpeechFailure } from "../../core/speech-providers.ts";
import type * as Registry from "../registry.ts";

export function registerSpeech({ command, group, CliError }: Pick<typeof Registry, "command" | "group" | "CliError">) {
  group({ name: "speech", summary: "Discover speech models, transcribe audio and read text aloud", defaultVerb: "models" });

  async function withSpeech<T extends object>(ctx: Registry.Ctx, action: (speech: ReturnType<typeof createSpeech>) => Promise<T | SpeechFailure>) {
    try {
      agentFor(ctx.e).assertEnabled();
      const result = await action(createSpeech(ctx.e));
      if ("error" in result) {
        const { error, ...details } = result;
        throw new CliError(error, result.code === "ai_consent" ? "conflict" : result.status === 400 ? "validation" : "external", details);
      }
      return result;
    } catch (err) {
      if (err instanceof AgentError) throw new CliError(err.message, "conflict", { code: err.code, status: err.status });
      if (err instanceof CliError || err instanceof EtudeError) throw err;
      throw new CliError(err instanceof Error ? err.message : String(err), "external");
    }
  }

  command({
    name: "speech models",
    summary: "List transcription and speech models, voices and key availability.",
    examples: ["etude speech models"],
    output: "{ stt: { hasKey, keys, models }, tts: { hasKey, models } }",
    run: (ctx) => withSpeech(ctx, async (speech) => {
      const [stt, tts] = await Promise.all([speech.sttModels(), speech.ttsModels()]);
      return { stt, tts };
    }),
  });

  const model = { name: "model", type: "string" as const, description: "Model ID from `speech models`." };
  command({
    name: "speech transcribe",
    summary: "Transcribe a base64 audio clip. Use - to read base64 from stdin.",
    args: [{ name: "data", required: true, description: "Base64 audio or - for stdin." }],
    flags: [
      model,
      { name: "audio-format", type: "string", description: "Audio format (default wav).", values: ["wav", "mp3", "m4a", "webm", "ogg", "aac", "flac"] },
      { name: "local-url", type: "string", description: "Loopback HTTP endpoint for local/custom." },
      { name: "local-model", type: "string", description: "Model name for local/custom." },
    ],
    examples: ["etude speech transcribe - --audio-format wav --model local/voxtype"],
    output: "{ text, model? }",
    run: (ctx) => withSpeech(ctx, (speech) => {
      if ((ctx.agent || ctx.mcp) && ctx.flags["local-url"]) throw new CliError("Only the user can choose a local speech endpoint.", "validation");
      return speech.transcribe({
        data: ctx.args.data === "-" ? ctx.stdin() : ctx.args.data, format: ctx.flags["audio-format"],
        model: ctx.flags.model, localUrl: ctx.flags["local-url"], localModel: ctx.flags["local-model"],
      });
    }),
  });

  command({
    name: "speech speak",
    summary: "Read text aloud and return base64 audio.",
    args: [{ name: "text", required: true, description: "Text to speak or - for stdin." }],
    flags: [model, { name: "voice", type: "string", description: "Voice supported by the selected model." }],
    examples: ['etude speech speak "Welcome back" --voice sarah'],
    output: "{ audio: base64, contentType }",
    run: (ctx) => withSpeech(ctx, async (speech) => {
      const result = await speech.speak({ text: ctx.args.text === "-" ? ctx.stdin() : ctx.args.text, model: ctx.flags.model, voice: ctx.flags.voice });
      return "error" in result ? result : { audio: Buffer.from(result.audio).toString("base64"), contentType: result.contentType };
    }),
  });
}
